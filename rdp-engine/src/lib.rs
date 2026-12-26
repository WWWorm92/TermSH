use anyhow::{Context, Result};
use ironrdp::{connector, pdu::{gcc::{ConnectionType, KeyboardType, RdpVersion}, rdp::{capability_sets::MajorPlatformType, client_info::{PerformanceFlags, TimezoneInfo}}}};
use serde::Deserialize;
use std::{io::{self, Write}, net::{TcpStream, ToSocketAddrs}, sync::{Arc, atomic::{AtomicBool, Ordering}}, time::{Duration, Instant}};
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
    certificate_seen: Arc<AtomicBool>,
    output: Arc<dyn Output>,
    standard: Arc<dyn rustls::client::danger::ServerCertVerifier>,
    provider: Arc<rustls::crypto::CryptoProvider>,
}
impl rustls::client::danger::ServerCertVerifier for PinVerifier {
    fn verify_server_cert(&self, cert: &rustls::pki_types::CertificateDer<'_>, intermediates: &[rustls::pki_types::CertificateDer<'_>], name: &rustls::pki_types::ServerName<'_>, ocsp: &[u8], now: rustls::pki_types::UnixTime) -> Result<rustls::client::danger::ServerCertVerified, rustls::Error> {
        self.certificate_seen.store(true, Ordering::Relaxed);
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

// Only retry transport failures or pre-certificate protocol-negotiation alerts.
// Do not retry a rejected/pinned certificate, an authentication error, or a timeout.
fn retryable_tls_error(error: &io::Error, certificate_seen: bool) -> bool {
    if certificate_seen { return false; }
    if matches!(error.kind(), io::ErrorKind::ConnectionReset | io::ErrorKind::ConnectionAborted | io::ErrorKind::BrokenPipe | io::ErrorKind::UnexpectedEof) { return true; }
    matches!(error.get_ref().and_then(|e| e.downcast_ref::<rustls::Error>()),
        Some(rustls::Error::AlertReceived(
            rustls::AlertDescription::HandshakeFailure | rustls::AlertDescription::ProtocolVersion |
            rustls::AlertDescription::IllegalParameter | rustls::AlertDescription::UnrecognisedName
        )))
}

#[cfg(test)]
mod tls_retry_tests {
    use super::*;
    #[test]
    fn only_retries_before_certificate() {
        let reset = io::Error::from(io::ErrorKind::ConnectionReset);
        assert!(retryable_tls_error(&reset, false));
        assert!(!retryable_tls_error(&reset, true));
        assert!(!retryable_tls_error(&io::Error::from(io::ErrorKind::TimedOut), false));
        let alert = io::Error::new(io::ErrorKind::InvalidData, rustls::Error::AlertReceived(rustls::AlertDescription::ProtocolVersion));
        assert!(retryable_tls_error(&alert, false));
        assert!(!retryable_tls_error(&alert, true));
        let cert = io::Error::new(io::ErrorKind::InvalidData, rustls::Error::General("Certificate fingerprint mismatch".into()));
        assert!(!retryable_tls_error(&cert, false));
    }
}

pub fn connect(req: Request, input_rx: std::sync::mpsc::Receiver<Vec<InputEvent>>, output: Arc<dyn Output>) -> Result<()> {
    anyhow::ensure!(req.port != 0 && !req.host.trim().is_empty(), "Invalid endpoint");
    let roots = Arc::new(rustls::RootCertStore::from_iter(webpki_roots::TLS_SERVER_ROOTS.iter().cloned()));
    let provider = Arc::new(rustls::crypto::ring::default_provider());
    let standard = rustls::client::WebPkiServerVerifier::builder_with_provider(roots.clone(), provider.clone()).build()?;
    let pin = req.fingerprint.as_ref().filter(|p| !p.trim().is_empty()).map(|p| p.replace(':', "").trim().to_ascii_lowercase());
    if let Some(p) = &pin {
        anyhow::ensure!(p.len() == 64 && p.bytes().all(|b| b.is_ascii_hexdigit()), "Invalid SHA256 fingerprint");
    }
    let addr = (req.host.as_str(), req.port).to_socket_addrs()?.next().context("No address")?;
    let name = rustls::pki_types::ServerName::try_from(req.host.clone())?;
    let mut first_tls_error: Option<io::Error> = None;
    let (mut framed, result) = loop {
        let compatibility = first_tls_error.is_some();
        let tcp = TcpStream::connect_timeout(&addr, Duration::from_secs(10))?;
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
        // Some RDP TLS stacks reject a modern ClientHello or the SNI extension.
        // Retry only before any certificate was presented, using a fresh RDP negotiation.
        // TLS 1.2 remains authenticated; never retry certificate or credential failures.
        let certificate_seen = Arc::new(AtomicBool::new(false));
        let versions: &[&rustls::SupportedProtocolVersion] = if compatibility {
            &[&rustls::version::TLS12]
        } else {
            &[&rustls::version::TLS13, &rustls::version::TLS12]
        };
        let mut tls = rustls::ClientConfig::builder_with_provider(provider.clone())
            .with_protocol_versions(versions)?.with_root_certificates((*roots).clone()).with_no_client_auth();
        tls.dangerous().set_certificate_verifier(Arc::new(PinVerifier {
            pin: pin.clone(), certificate_seen: certificate_seen.clone(), standard: standard.clone(), provider: provider.clone(), output: output.clone(),
        }));
        tls.resumption = rustls::client::Resumption::disabled();
        tls.enable_sni = !compatibility;
        let mut stream = rustls::StreamOwned::new(rustls::ClientConnection::new(Arc::new(tls), name.clone())?, framed.into_inner_no_leftover());
        if let Err(error) = stream.flush() {
            if !compatibility && retryable_tls_error(&error, certificate_seen.load(Ordering::Relaxed)) {
                first_tls_error = Some(error);
                output.control(serde_json::json!({"event":"status","message":"Retrying secure TLS 1.2 compatibility mode"}));
                continue;
            }
            if let Some(first) = first_tls_error {
                return Err(error).with_context(|| format!("TLS handshake (TLS 1.2 compatibility; initial attempt: {first})"));
            }
            return Err(error).context("TLS handshake");
        }
        let cert = stream.conn.peer_certificates().and_then(|c| c.first()).context("Missing server certificate")?;
        let cert = x509_cert::Certificate::from_der(cert.as_ref())?;
        let key = cert.tbs_certificate.subject_public_key_info.subject_public_key.as_bytes().context("Invalid public key")?.to_vec();
        let upgraded = ironrdp_blocking::mark_as_upgraded(upgrade, &mut connector);
        let mut framed = ironrdp_blocking::Framed::new(stream);
        let mut network = sspi::network_client::reqwest_network_client::ReqwestNetworkClient;
        let result = ironrdp_blocking::connect_finalize(upgraded, connector, &mut framed, &mut network, req.host.clone().into(), key, None)
            .and_then(connector::ConnectionOutcome::into_connected).context("RDP authentication and activation")?;
        break (framed, result);
    };
    output.control(serde_json::json!({"event":"connected","width":result.desktop_size.width,"height":result.desktop_size.height}));
    // Keep TLS and the RDP state machine on one thread. A short read timeout
    // lets the worker service queued input even when the desktop is idle.
    framed.get_inner_mut().0.sock.set_read_timeout(Some(Duration::from_millis(8)))?;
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
                                    framed.get_inner_mut().0.sock.set_read_timeout(Some(Duration::from_millis(if enabled {8} else {50})))?;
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

