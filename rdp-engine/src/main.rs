use anyhow::{Context, Result};
use ironrdp::{connector, pdu::{gcc::KeyboardType, rdp::{capability_sets::MajorPlatformType, client_info::{PerformanceFlags, TimezoneInfo}}}};
use serde::Deserialize;
use std::{io::{self, BufRead, Read, Write}, net::{TcpStream, ToSocketAddrs}, sync::Arc, time::Duration};
use x509_cert::der::Decode;

#[derive(Deserialize)]
struct Request { host: String, port: u16, username: String, password: String, domain: Option<String>, fingerprint: Option<String> }

#[derive(Debug)]
struct PinVerifier {
    pin: Option<String>,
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
            println!("{}", serde_json::json!({"event":"certificate","fingerprint":actual}));
            let _ = io::stdout().flush();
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

fn connect(req: Request) -> Result<()> {
    anyhow::ensure!(req.port != 0 && !req.host.trim().is_empty(), "Invalid endpoint");
    let addr = (req.host.as_str(), req.port).to_socket_addrs()?.next().context("No address")?;
    let tcp = TcpStream::connect_timeout(&addr, Duration::from_secs(10))?;
    tcp.set_read_timeout(Some(Duration::from_secs(15)))?;
    tcp.set_write_timeout(Some(Duration::from_secs(15)))?;
    let local = tcp.local_addr()?;
    let config = connector::Config {
        credentials: connector::Credentials::UsernamePassword { username: req.username, password: req.password },
        domain: req.domain, enable_tls: true, enable_credssp: true,
        keyboard_type: KeyboardType::IbmEnhanced, keyboard_subtype: 0, keyboard_layout: 0,
        keyboard_functional_keys_count: 12, ime_file_name: String::new(), dig_product_id: String::new(),
        desktop_size: connector::DesktopSize { width: 1280, height: 720 },
        bitmap: None, client_build: 0, client_name: "TermSH".into(), client_dir: String::new(),
        platform: if cfg!(windows) { MajorPlatformType::WINDOWS } else { MajorPlatformType::UNIX },
        enable_server_pointer: false, request_data: None, autologon: true, enable_audio_playback: false,
        compression_type: None, pointer_software_rendering: true, multitransport_flags: None,
        performance_flags: PerformanceFlags::default(), desktop_scale_factor: 0, hardware_id: None,
        license_cache: None, timezone_info: TimezoneInfo::default(), alternate_shell: String::new(), work_dir: String::new(),
    };
    let mut framed = ironrdp_blocking::Framed::new(tcp);
    let mut connector = connector::ClientConnector::new(config, local);
    let upgrade = ironrdp_blocking::connect_begin(&mut framed, &mut connector)?;
    let roots = Arc::new(rustls::RootCertStore::from_iter(webpki_roots::TLS_SERVER_ROOTS.iter().cloned()));
    let provider = Arc::new(rustls::crypto::ring::default_provider());
    let standard = rustls::client::WebPkiServerVerifier::builder_with_provider(roots.clone(), provider.clone()).build()?;
    let pin = req.fingerprint.as_ref().filter(|p| !p.trim().is_empty()).map(|p| p.replace(':', "").trim().to_ascii_lowercase());
    if let Some(p) = &pin {
        anyhow::ensure!(p.len() == 64 && p.bytes().all(|b| b.is_ascii_hexdigit()), "Invalid SHA256 fingerprint");
    }
    let mut tls = rustls::ClientConfig::builder_with_provider(provider.clone())
        .with_safe_default_protocol_versions()?.with_root_certificates((*roots).clone()).with_no_client_auth();
    tls.dangerous().set_certificate_verifier(Arc::new(PinVerifier { pin, standard, provider }));
    tls.resumption = rustls::client::Resumption::disabled();
    let name = rustls::pki_types::ServerName::try_from(req.host.clone())?;
    let mut stream = rustls::StreamOwned::new(rustls::ClientConnection::new(Arc::new(tls), name)?, framed.into_inner_no_leftover());
    stream.flush()?;
    let cert = stream.conn.peer_certificates().and_then(|c| c.first()).context("Missing server certificate")?;
    let cert = x509_cert::Certificate::from_der(cert.as_ref())?;
    let key = cert.tbs_certificate.subject_public_key_info.subject_public_key.as_bytes().context("Invalid public key")?.to_vec();
    let upgraded = ironrdp_blocking::mark_as_upgraded(upgrade, &mut connector);
    let mut framed = ironrdp_blocking::Framed::new(stream);
    let mut network = sspi::network_client::reqwest_network_client::ReqwestNetworkClient;
    let result = ironrdp_blocking::connect_finalize(upgraded, connector, &mut framed, &mut network, req.host.into(), key, None)?;
    println!("{}", serde_json::json!({"event":"connected","width":result.desktop_size.width,"height":result.desktop_size.height}));
    use ironrdp::session::{ActiveStageBuilder, ActiveStageOutput, image::DecodedImage};
    let mut image = DecodedImage::new(ironrdp::graphics::image_processing::PixelFormat::RgbA32, result.desktop_size.width, result.desktop_size.height);
    let mut stage = ActiveStageBuilder {
        static_channels: result.static_channels, user_channel_id: result.user_channel_id,
        io_channel_id: result.io_channel_id, message_channel_id: result.message_channel_id,
        share_id: result.share_id, compression_type: result.compression_type,
        enable_server_pointer: result.enable_server_pointer, pointer_software_rendering: result.pointer_software_rendering,
    }.build();
    loop {
        let (action, payload) = framed.read_pdu()?;
        for output in stage.process(&mut image, action, &payload)? {
            match output {
                ActiveStageOutput::ResponseFrame(frame) => framed.write_all(&frame)?,
                ActiveStageOutput::GraphicsUpdate(_) => {
                    let mut out = io::stdout().lock();
                    writeln!(out, "{}", serde_json::json!({"event":"frame","width":image.width(),"height":image.height(),"bytes":image.data().len()}))?;
                    out.write_all(image.data())?;
                    out.flush()?;
                }
                ActiveStageOutput::Terminate(_) => return Ok(()),
                _ => {}
            }
        }
    }
}

fn main() {
    // Credentials travel over stdin, never command-line arguments.
    let mut line = String::new();
    let result = (|| -> Result<()> {
        io::stdin().lock().take(65536).read_line(&mut line)?;
        let request = serde_json::from_str(&line).context("Invalid connection request")?;
        line.clear();
        connect(request)
    })();
    if let Err(error) = result {
        println!("{}", serde_json::json!({"event":"error","message":error.to_string()}));
        std::process::exit(1);
    }
}
