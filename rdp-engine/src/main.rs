use anyhow::{Context, Result};
use std::{io::{self, BufRead, Read, Write}, sync::Arc};
use termsh_rdp_engine::{connect, Frame, InputEvent, Output};

#[derive(Debug)]
struct PipeOutput { frame_tx: std::sync::mpsc::SyncSender<Frame> }
impl Output for PipeOutput {
    fn control(&self, event: serde_json::Value) {
        let mut out = io::stdout().lock();
        let _ = writeln!(out, "{}", event);
        let _ = out.flush();
    }
    fn frame(&self, frame: Frame) -> bool { self.frame_tx.try_send(frame).is_ok() }
}

fn main() {
    let result = (|| -> Result<()> {
        let mut line = String::new();
        io::stdin().lock().take(65536).read_line(&mut line)?;
        let request = serde_json::from_str(&line).context("Invalid connection request")?;
        line.clear();
    let (input_tx, input_rx) = std::sync::mpsc::sync_channel::<Vec<InputEvent>>(32);
    std::thread::spawn(move || {
        let stdin = io::stdin();
        let mut reader = stdin.lock();
        loop {
            let mut line = String::new();
            match (&mut reader).take(65536).read_line(&mut line) {
                Ok(0) | Err(_) => break,
                Ok(_) if !line.ends_with('\n') => break,
                Ok(_) => {}
            }
            let Ok(events) = serde_json::from_str::<Vec<InputEvent>>(&line) else { break; };
            if events.len() > 128 || input_tx.send(events).is_err() { break; }
        }
    });
    let (frame_tx, frame_rx) = std::sync::mpsc::sync_channel::<Frame>(1);
    std::thread::spawn(move || {
        for frame in frame_rx {
            let mut out = io::stdout().lock();
            let result = (|| -> io::Result<()> {
                writeln!(out, "{}", serde_json::json!({"event":"frame","width":frame.width,"height":frame.height,"bytes":frame.pixels.len()}))?;
                out.write_all(&frame.pixels)?;
                out.flush()
            })();
            if result.is_err() { break; }
        }
    });
        connect(request, input_rx, Arc::new(PipeOutput { frame_tx }))
    })();
    if let Err(error) = result {
        println!("{}", serde_json::json!({"event":"error","message":format!("{error:#}")}));
        let _ = io::stdout().flush();
        std::process::exit(1);
    }
}
