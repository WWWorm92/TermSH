use anyhow::{Context, Result};
use ironrdp::{connector, pdu::{gcc::{ConnectionType, KeyboardType, RdpVersion}, rdp::{capability_sets::MajorPlatformType, client_info::{PerformanceFlags, TimezoneInfo}}}};
use serde::Deserialize;
use std::{io::{self, Write}, net::{TcpStream, ToSocketAddrs}, sync::Arc, time::{Duration, Instant}};
use x509_cert::der::Decode;
mod remote_input;
pub use remote_input::InputEvent;
use remote_input::apply_event;

#[derive(Deserialize)]
pub struct Request { pub host: String, pub port: u16, pub username: String, pub password: String, pub domain: Option<String>, pub fingerprint: Option<String>, pub width: Option<u16>, pub height: Option<u16>, pub fps: Option<u16> }

#[derive(Debug)]
pub struct Frame { pub width: u16, pub height: u16, pub pixels: Vec<u8> }
pub trait Output: Send + Sync + std::fmt::Debug {
    fn control(&self, event: serde_json::Value);
    fn frame(&self, frame: Frame) -> bool;
}

#[derive(Debug)]
struct PinVerifier {
    pin: Option<String>,
    output: Arc<dyn Output>,
    standard: Arc<dyn rustls::client::danger::ServerCertVerifier>,
    provider: Arc<rustls::crypto::CryptoProvider>,
}
impl rustls::client::danger::ServerCertVerifier for PinVerifier {
    fn verify_server_cert(&self, cert: &rustls::pki_types::CertificateDer<'_>, intermediates: &[rustls::pki_types::CertificateDer<'_>], name: &rustls::pki_types::ServerName<'_>, ocsp: &[u8], now: rustls::pki_types::UnixTime) -> Result<rustls::client::danger::ServerCertVerified, rustls::Error> {
        use sha2::{Digest, Sha256};
        let actual = format!("{:x}", Sha256::digest(cert.as_ref()));
        if self.pin.is_none() && self.standard.verify_server_cert(cert, intermediates, name, ocsp, now).is_ok() {
            return Ok(rustls::client::danger::ServerCertVerified::assertion());
        }
        if self.pin.as_deref() != Some(actual.as_str()) {
            self.output.control(serde_json::json!({"event":"certificate","fingerprint":actual}));
            return Err(rustls::Error::General(format!("Certificate fingerprint mismatch. Received SHA256: {actual}")));
        }
        Ok(rustls::client::danger::ServerCertVerified::assertion())
    }
    fn verify_tls12_signature(&self, msg: &[u8], cert: &rustls::pki_types::CertificateDer<'_>, sig: &rustls::DigitallySignedStruct) -> Result<rustls::client::danger::HandshakeSignatureValid, rustls::Error> {
        rustls::crypto::verify_tls12_signature(msg, cert, sig, &self.provider.signature_verification_algorithms)
    }
    fn verify_tls13_signature(&self, msg: &[u8], cert: &rustls::pki_types::CertificateDer<'_>, sig: &rustls::DigitallySignedStruct) -> Result<rustls::client::danger::HandshakeSignatureValid, rustls::Error> {
        rustls::crypto::verify_tls13_signature(msg, cert, sig, &self.provider.signature_verification_algorithms)
    }
    fn supported_verify_schemes(&self) -> Vec<rustls::SignatureScheme> {
        self.provider.signature_verification_algorithms.supported_schemes()
    }
}

fn tls_handshake(socket: TcpStream, host: &str, tls12_only: bool) -> Result<openssl::ssl::SslStream<TcpStream>> {
    use openssl::ssl::{SslConnector, SslMethod, SslVerifyMode, SslVersion};
    let mut tls = SslConnector::builder(SslMethod::tls_client())?;
    tls.set_min_proto_version(Some(SslVersion::TLS1_2))?;
    if tls12_only {
        tls.set_max_proto_version(Some(SslVersion::TLS1_2))?;
    }
    tls.set_security_level(2);
    tls.set_cipher_list("ECDHE+AESGCM:ECDHE+CHACHA20:ECDHE+AES:RSA+AESGCM:RSA+AES:!aNULL:!eNULL:!MD5:!3DES:!RC4:!PSK:!SRP:!DSS")?;
    // The caller MUST verify the peer with verify_tls_peer before sending any
    // application data. This permits explicit fingerprint confirmation for
    // private/self-signed certificates on all platforms, including Android.
    tls.set_verify(SslVerifyMode::NONE);
    let mut tls = tls.build().configure()?;
    tls.set_verify_hostname(false);
    tls.connect(host, socket).map_err(|e| anyhow::anyhow!("OpenSSL RDP TLS handshake: {e}"))
}

fn verify_tls_peer(
    stream: &openssl::ssl::SslStream<TcpStream>,
    host: &str,
    pin: Option<String>,
    output: Arc<dyn Output>,
) -> Result<Vec<u8>> {
    let name = rustls::pki_types::ServerName::try_from(host.to_owned())?;
    let roots = Arc::new(rustls::RootCertStore::from_iter(webpki_roots::TLS_SERVER_ROOTS.iter().cloned()));
    let provider = Arc::new(rustls::crypto::ring::default_provider());
    let standard = rustls::client::WebPkiServerVerifier::builder_with_provider(roots, provider.clone()).build()?;
    let leaf = stream.ssl().peer_certificate().context("Missing server certificate")?.to_der()?;
    let intermediates: Vec<_> = stream.ssl().peer_cert_chain().into_iter()
        .flat_map(|chain| chain.iter())
        .map(|cert| cert.to_der())
        .collect::<Result<Vec<_>, _>>()?
        .into_iter().filter(|der| der != &leaf)
        .map(rustls::pki_types::CertificateDer::from).collect();
    let verifier = PinVerifier { pin, standard, provider, output };
    rustls::client::danger::ServerCertVerifier::verify_server_cert(
        &verifier, &rustls::pki_types::CertificateDer::from(leaf.as_slice()),
        &intermediates, &name, &[], rustls::pki_types::UnixTime::now(),
    ).context("RDP server certificate verification")?;
    let cert = x509_cert::Certificate::from_der(&leaf)?;
    let key = cert.tbs_certificate.subject_public_key_info.subject_public_key.as_bytes().context("Invalid public key")?.to_vec();
    Ok(key)
}

pub fn connect(req: Request, input_rx: std::sync::mpsc::Receiver<Vec<InputEvent>>, output: Arc<dyn Output>) -> Result<()> {
    anyhow::ensure!(req.port != 0 && !req.host.trim().is_empty(), "Invalid endpoint");
    output.control(serde_json::json!({"event":"progress","step":1,"message":"TCP connection and RDP negotiation"}));
    let addresses: Vec<_> = (req.host.as_str(), req.port).to_socket_addrs()?.collect();
    let mut previous_tls_error = None;
    let (stream, upgrade, mut connector) = loop {
        let tls12_only = previous_tls_error.is_some();
        let tcp = addresses.iter().find_map(|addr| TcpStream::connect_timeout(addr, Duration::from_secs(10)).ok()).context("Unable to connect to any resolved RDP address")?;
        tcp.set_nodelay(true)?;
        tcp.set_read_timeout(Some(Duration::from_secs(15)))?;
        tcp.set_write_timeout(Some(Duration::from_secs(15)))?;
        let local = tcp.local_addr()?;
        let config = connector::Config {
            credentials: connector::Credentials::UsernamePassword { username: req.username.clone(), password: req.password.clone() },
            domain: req.domain.clone(), enable_tls: true, enable_credssp: true, enable_standard_rdp_security: false,
            keyboard_type: KeyboardType::IBM_ENHANCED, keyboard_subtype: 0, keyboard_layout: 0,
            keyboard_functional_keys_count: 12, connection_type: ConnectionType::Lan, ime_file_name: String::new(), dig_product_id: String::new(),
            desktop_size: connector::DesktopSize { width: req.width.unwrap_or(1280).clamp(640, 3840), height: req.height.unwrap_or(720).clamp(480, 2160) },
            monitor_layout: None, bitmap: None, client_build: 0, client_name: "TermSH".into(), client_dir: String::new(),
            platform: if cfg!(windows) { MajorPlatformType::WINDOWS } else { MajorPlatformType::UNIX },
            enable_server_pointer: false, request_data: None, autologon: true, enable_audio_playback: false, enable_audio_capture: false, redirect_multiple_audio_devices: false, audio_playback_mode: None,
            compression_type: None, pointer_software_rendering: true, multitransport_flags: None, support_dyn_vc_gfx_protocol: true, rdp_version: RdpVersion::V5_PLUS,
            performance_flags: PerformanceFlags::default(), desktop_scale_factor: 0, desktop_physical_size: None, desktop_orientation: None, device_scale_factor: None, monitor_extended_layout: None, relative_mouse_input: false, hardware_id: None,
            license_cache: None, timezone_info: TimezoneInfo::default(), dynamic_time_zone: None, alternate_shell: String::new(), work_dir: String::new(), remote_application_mode: false, rail_support_level: ironrdp::pdu::rdp::capability_sets::RailSupportLevel::empty(),
        };
        let mut framed = ironrdp_blocking::Framed::new(tcp);
        // GNOME Remote Desktop requires the graphics pipeline; register the real DVC
        // processor before advertising it. Without an H.264 decoder it negotiates
        // the non-AVC graphics codecs (including RemoteFX Progressive).
        struct EgfxHandler;
        impl ironrdp_egfx::client::GraphicsPipelineHandler for EgfxHandler {}
        let gfx = ironrdp_egfx::client::GraphicsPipelineClient::new(Box::new(EgfxHandler), None);
        let channels = ironrdp::dvc::DrdynvcClient::new().with_dynamic_channel(gfx);
        let mut connector = connector::ClientConnector::new(config, local).with_static_channel(channels);
        let upgrade = ironrdp_blocking::connect_begin(&mut framed, &mut connector).context("RDP negotiation")?;
        output.control(serde_json::json!({"event":"progress","step":2,"message":"TLS handshake and certificate verification"}));
        match tls_handshake(framed.into_inner_no_leftover(), &req.host, tls12_only) {
            Ok(stream) => break (stream, upgrade, connector),
            Err(error) if !tls12_only => {
                output.control(serde_json::json!({"event":"progress","step":2,"message":format!("{error:#}; retrying with TLS 1.2 only")}));
                previous_tls_error = Some(error);
            }
            Err(error) => return Err(error).with_context(|| format!("TLS 1.2/1.3 attempt also failed: {:#}", previous_tls_error.as_ref().expect("previous TLS error"))),
        }
    };
    let pin = req.fingerprint.as_ref().filter(|p| !p.trim().is_empty()).map(|p| p.replace(':', "").trim().to_ascii_lowercase());
    if let Some(p) = &pin {
        anyhow::ensure!(p.len() == 64 && p.bytes().all(|b| b.is_ascii_hexdigit()), "Invalid SHA256 fingerprint");
    }
    let key = verify_tls_peer(&stream, &req.host, pin, output.clone())?;
    let tls_version = stream.ssl().version_str().to_owned();
    let cipher = stream.ssl().current_cipher().map(|suite| suite.name().to_owned());
    output.control(serde_json::json!({"event":"progress","step":2,"message":format!("OpenSSL {} / {}", tls_version, cipher.as_deref().unwrap_or("unknown"))}));
    let upgraded = ironrdp_blocking::mark_as_upgraded(upgrade, &mut connector);
    let mut framed = ironrdp_blocking::Framed::new(stream);
    let mut network = sspi::network_client::reqwest_network_client::ReqwestNetworkClient;
    output.control(serde_json::json!({"event":"progress","step":3,"message":"RDP authentication and desktop activation"}));
    let result = ironrdp_blocking::connect_finalize(upgraded, connector, &mut framed, &mut network, req.host.into(), key, None)
        .and_then(connector::ConnectionOutcome::into_connected).with_context(|| format!("RDP authentication and activation (TLS {tls_version:?}, cipher {cipher:?})"))?;
    output.control(serde_json::json!({"event":"progress","step":4,"message":"Remote desktop activated"}));
    output.control(serde_json::json!({"event":"connected","width":result.desktop_size.width,"height":result.desktop_size.height}));
    // Keep TLS and the RDP state machine on one thread. A short read timeout
    // lets the worker service queued input even when the desktop is idle.
    framed.get_inner_mut().0.get_mut().set_read_timeout(Some(Duration::from_millis(8)))?;
    let mut input_state = ironrdp::input::Database::new();
    use ironrdp::session::{ActiveStageBuilder, ActiveStageOutput, image::DecodedImage};
    let mut image = DecodedImage::new(ironrdp::graphics::image_processing::PixelFormat::RgbA32, result.desktop_size.width, result.desktop_size.height);
    let mut stage = ActiveStageBuilder {
        static_channels: result.static_channels, user_channel_id: result.user_channel_id,
        io_channel_id: result.io_channel_id, message_channel_id: result.message_channel_id,
        share_id: result.share_id, compression_type: result.compression_type,
        enable_server_pointer: result.enable_server_pointer, pointer_software_rendering: result.pointer_software_rendering,
    }.build();
    // The protocol thread must never wait for the UI to consume a frame.
    // Send at most 30 snapshots per second; a full queue keeps the image dirty
    // so the next successful snapshot contains every intervening update.
    let frame_interval = Duration::from_millis(1000 / u64::from(req.fps.unwrap_or(30).clamp(5, 60)));
    let mut dirty = true;
    let mut rendering = true;
    let mut last_frame = Instant::now() - frame_interval;
    loop {
        // Bound each drain so continuous mouse motion cannot starve the server.
        for _ in 0..4 {
            match input_rx.try_recv() {
                Ok(batch) => {
                    let mut events = Vec::new();
                    for event in batch {
                        match event {
                            InputEvent::Rendering { enabled } => {
                                if rendering != enabled {
                                    rendering = enabled;
                                    dirty = true;
                                    framed.get_inner_mut().0.get_mut().set_read_timeout(Some(Duration::from_millis(if enabled {8} else {50})))?;
                                }
                            }
                            other => events.extend(apply_event(&mut input_state, other, image.width(), image.height())),
                        }
                    }
                    for output in stage.process_fastpath_input(&mut image, &events).context("Send RDP input")? {
                        if let ActiveStageOutput::ResponseFrame(frame) = output { framed.write_all(&frame)?; }
                    }
                }
                Err(std::sync::mpsc::TryRecvError::Empty) => break,
                Err(std::sync::mpsc::TryRecvError::Disconnected) => return Ok(()),
            }
        }
        if rendering && dirty && last_frame.elapsed() >= frame_interval {
            last_frame = Instant::now();
            let frame = Frame { width: image.width(), height: image.height(), pixels: image.data().to_vec() };
            if output.frame(frame) { dirty = false; }
        }
        let (action, payload) = match framed.read_pdu() {
            Ok(pdu) => pdu,
            Err(e) if matches!(e.kind(), io::ErrorKind::WouldBlock | io::ErrorKind::TimedOut) => continue,
            Err(e) => return Err(e).context("Read active-session RDP packet"),
        };
        for output in stage.process(&mut image, action, &payload, framed.last_read_at()).context("Process RDP graphics or channel packet")? {
            match output {
                ActiveStageOutput::ResponseFrame(frame) => framed.write_all(&frame)?,
                ActiveStageOutput::GraphicsUpdate(_) => dirty = true,
                ActiveStageOutput::Terminate(_) => return Ok(()),
                _ => {}
            }
        }
    }
}


#[cfg(test)]
mod tls_tests {
    use super::*;
    use openssl::{asn1::Asn1Time, hash::MessageDigest, pkey::PKey, rsa::Rsa, ssl::{SslAcceptor, SslMethod, SslVersion}, x509::{X509NameBuilder, X509}};
    use sha2::{Digest, Sha256};
    use std::{net::TcpListener, sync::Mutex};

    #[derive(Debug, Default)]
    struct Capture(Mutex<Vec<serde_json::Value>>);
    impl Output for Capture {
        fn control(&self, event: serde_json::Value) { self.0.lock().unwrap().push(event); }
        fn frame(&self, _: Frame) -> bool { false }
    }

    #[test]
    fn rsa_tls12_compatibility_and_certificate_gate() -> Result<()> {
        let key = PKey::from_rsa(Rsa::generate(2048)?)?;
        let mut name = X509NameBuilder::new()?;
        name.append_entry_by_text("CN", "localhost")?;
        let name = name.build();
        let mut certificate = X509::builder()?;
        certificate.set_version(2)?;
        certificate.set_subject_name(&name)?;
        certificate.set_issuer_name(&name)?;
        certificate.set_pubkey(&key)?;
        let not_before = Asn1Time::days_from_now(0)?;
        let not_after = Asn1Time::days_from_now(1)?;
        certificate.set_not_before(&not_before)?;
        certificate.set_not_after(&not_after)?;
        certificate.sign(&key, MessageDigest::sha256())?;
        let certificate = certificate.build();
        let pin = format!("{:x}", Sha256::digest(certificate.to_der()?));
        let mut server = SslAcceptor::mozilla_intermediate_v5(SslMethod::tls_server())?;
        server.set_private_key(&key)?;
        server.set_certificate(&certificate)?;
        server.set_min_proto_version(Some(SslVersion::TLS1_2))?;
        server.set_max_proto_version(Some(SslVersion::TLS1_2))?;
        server.set_cipher_list("AES128-GCM-SHA256")?;
        let server = server.build();
        let listener = TcpListener::bind("127.0.0.1:0")?;
        let addr = listener.local_addr()?;
        // Serve three independent handshakes: untrusted, pinned, wrong pin.
        let worker = std::thread::spawn(move || {
            for _ in 0..3 {
                let (socket, _) = listener.accept().unwrap();
                socket.set_read_timeout(Some(Duration::from_secs(5))).unwrap();
                socket.set_write_timeout(Some(Duration::from_secs(5))).unwrap();
                let _stream = server.accept(socket).unwrap();
            }
        });
        let capture = Arc::new(Capture::default());
        for (fingerprint, trusted) in [(None, false), (Some(pin.clone()), true), (Some("0".repeat(64)), false)] {
            let socket = TcpStream::connect_timeout(&addr, Duration::from_secs(5))?;
            socket.set_read_timeout(Some(Duration::from_secs(5)))?;
            socket.set_write_timeout(Some(Duration::from_secs(5)))?;
            let stream = tls_handshake(socket, "localhost", false)?;
            assert_eq!(stream.ssl().version_str(), "TLSv1.2");
            assert_eq!(stream.ssl().current_cipher().unwrap().name(), "AES128-GCM-SHA256");
            assert_eq!(verify_tls_peer(&stream, "localhost", fingerprint, capture.clone()).is_ok(), trusted);
        }
        worker.join().expect("local TLS test server");
        let events = capture.0.lock().unwrap();
        assert_eq!(events.len(), 2);
        assert!(events.iter().all(|e| e["event"] == "certificate" && e["fingerprint"] == pin.as_str()));
        Ok(())
    }
}
