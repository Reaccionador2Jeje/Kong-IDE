use super::{workspace_root, Workspace};
use portable_pty::{native_pty_system, Child, CommandBuilder, MasterPty, PtySize};
use serde::Serialize;
use std::{
    collections::{HashMap, VecDeque}, io::{Read, Write},
    sync::{mpsc::{sync_channel, SyncSender}, Arc, Mutex}, thread,
};
use tauri::State;

const MAX_SCROLLBACK: usize = 512 * 1024;
#[derive(Default)]
struct Output { bytes: VecDeque<u8>, offset: u64, eof: bool }
impl Output {
    fn append(&mut self, data: &[u8]) {
        self.bytes.extend(data);
        let extra = self.bytes.len().saturating_sub(MAX_SCROLLBACK);
        self.bytes.drain(..extra);
        self.offset += extra as u64;
    }
    fn snapshot(&self, cursor: u64) -> PtySnapshot {
        let truncated = cursor < self.offset;
        let first = cursor.max(self.offset).min(self.offset + self.bytes.len() as u64);
        let data = self.bytes.iter().skip((first - self.offset) as usize).take(65536).copied().collect::<Vec<_>>();
        let cursor = first + data.len() as u64;
        PtySnapshot { data, cursor, truncated, eof: self.eof && cursor == self.offset + self.bytes.len() as u64 }
    }
}
#[derive(Serialize)]
pub struct PtySnapshot { data: Vec<u8>, cursor: u64, truncated: bool, eof: bool }
struct Session {
    master: Box<dyn MasterPty + Send>,
    child: Box<dyn Child + Send + Sync>,
    input: SyncSender<Vec<u8>>,
    output: Arc<Mutex<Output>>,
}
impl Drop for Session {
    fn drop(&mut self) {
        let _ = self.child.kill();
        let _ = self.child.wait();
    }
}
#[derive(Default)]
pub struct PtySessions(Mutex<HashMap<String, Session>>);

fn size(rows: u16, cols: u16) -> PtySize {
    PtySize { rows: rows.clamp(2, 500), cols: cols.clamp(2, 1000), pixel_width: 0, pixel_height: 0 }
}
#[tauri::command]
pub fn pty_start(id: String, rows: u16, cols: u16, state: State<'_, Workspace>, terminals: State<'_, PtySessions>) -> Result<(), String> {
    let root = workspace_root(&state)?;
    let mut sessions = terminals.0.lock().map_err(|e| e.to_string())?;
    if sessions.len() >= 12 || sessions.contains_key(&id) { return Err("Terminal limit reached or duplicate ID".into()); }
    let pair = native_pty_system().openpty(size(rows, cols)).map_err(|e| e.to_string())?;
    #[cfg(windows)]
    let shell = std::env::var("COMSPEC").unwrap_or_else(|_| "cmd.exe".into());
    #[cfg(not(windows))]
    let shell = std::env::var("SHELL").unwrap_or_else(|_| "/bin/sh".into());
    let mut cmd = CommandBuilder::new(shell);
    cmd.cwd(root);
    cmd.env("TERM", "xterm-256color");
    let mut reader = pair.master.try_clone_reader().map_err(|e| e.to_string())?;
    let mut writer = pair.master.take_writer().map_err(|e| e.to_string())?;
    let child = pair.slave.spawn_command(cmd).map_err(|e| e.to_string())?;
    drop(pair.slave);
    let output = Arc::new(Mutex::new(Output::default()));
    let out = output.clone();
    thread::spawn(move || {
        let mut buf = [0u8; 8192];
        loop {
            match reader.read(&mut buf) {
                Ok(0) => break,
                Ok(n) => { if let Ok(mut out) = out.lock() { out.append(&buf[..n]); } else { break; } }
                Err(e) if e.kind() == std::io::ErrorKind::Interrupted => continue,
                Err(_) => break,
            }
        }
        if let Ok(mut out) = out.lock() { out.eof = true; }
    });
    let (tx, rx) = sync_channel::<Vec<u8>>(128);
    thread::spawn(move || {
        while let Ok(bytes) = rx.recv() {
            if writer.write_all(&bytes).and_then(|_| writer.flush()).is_err() { break; }
        }
    });
    sessions.insert(id, Session { master: pair.master, child, input: tx, output });
    Ok(())
}
#[tauri::command]
pub fn pty_read(id: String, cursor: u64, terminals: State<'_, PtySessions>) -> Result<PtySnapshot, String> {
    let sessions = terminals.0.lock().map_err(|e| e.to_string())?;
    let session = sessions.get(&id).ok_or("Unknown terminal")?;
    let output = session.output.lock().map_err(|e| e.to_string())?;
    Ok(output.snapshot(cursor))
}
#[tauri::command]
pub fn pty_write(id: String, input: String, terminals: State<'_, PtySessions>) -> Result<(), String> {
    if input.len() > 65536 { return Err("Terminal paste exceeds 64 KiB".into()); }
    let sessions = terminals.0.lock().map_err(|e| e.to_string())?;
    sessions.get(&id).ok_or("Unknown terminal")?.input.try_send(input.into_bytes()).map_err(|e| e.to_string())
}
#[tauri::command]
pub fn pty_resize(id: String, rows: u16, cols: u16, terminals: State<'_, PtySessions>) -> Result<(), String> {
    let sessions = terminals.0.lock().map_err(|e| e.to_string())?;
    sessions.get(&id).ok_or("Unknown terminal")?.master.resize(size(rows, cols)).map_err(|e| e.to_string())
}
#[tauri::command]
pub fn pty_close(id: String, terminals: State<'_, PtySessions>) -> Result<(), String> {
    let removed = terminals.0.lock().map_err(|e| e.to_string())?.remove(&id);
    if let Some(session) = removed { thread::spawn(move || drop(session)); }
    Ok(())
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test] fn incremental_read_preserves_bytes() {
        let mut output = Output::default(); output.append(&[0x1b, 0xf0, 0x9f]);
        let first = output.snapshot(0); assert_eq!(first.data, vec![0x1b,0xf0,0x9f]);
        output.append(&[0x8d,0x8c]); assert_eq!(output.snapshot(first.cursor).data, vec![0x8d,0x8c]);
    }
    #[test] fn bounded_scrollback() {
        let mut output=Output::default(); output.append(&vec![1;MAX_SCROLLBACK+10]);
        assert_eq!(output.offset,10); assert_eq!(output.bytes.len(),MAX_SCROLLBACK);
        assert_eq!(output.snapshot(0).cursor,65546);
    }
}
