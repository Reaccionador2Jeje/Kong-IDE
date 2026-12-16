use std::{
    collections::HashMap,
    env,
    io::{Read, Write},
    path::{Path, PathBuf},
    sync::{
        atomic::{AtomicU32, Ordering},
        Arc, Mutex,
    },
    thread,
};

use portable_pty::{native_pty_system, CommandBuilder, MasterPty, PtySize, Child, PtySystem};
use serde::Serialize;
use tauri::State;

const MAX_BUFFER_BYTES: usize = 1_000_000;

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TerminalProfile {
    id: String,
    label: String,
    program: String,
    args: Vec<String>,
    available: bool,
    is_default: bool,
}

struct TerminalSession {
    master: Mutex<Box<dyn MasterPty + Send>>,
    writer: Mutex<Box<dyn Write + Send>>,
    child: Mutex<Box<dyn Child + Send + Sync>>,
    output: Arc<Mutex<String>>,
}

#[derive(Default)]
pub struct TerminalState {
    next_id: AtomicU32,
    sessions: Mutex<HashMap<u32, TerminalSession>>,
}

fn path_program(program: &str) -> Option<String> {
    let candidate = Path::new(program);
    if candidate.components().count() > 1 {
        return candidate.is_file().then(|| candidate.to_string_lossy().to_string());
    }

    let path = env::var_os("PATH")?;
    #[cfg(windows)]
    let extensions = env::var("PATHEXT").unwrap_or_else(|_| ".COM;.EXE;.BAT;.CMD".into())
        .split(';').map(str::to_string).collect::<Vec<_>>();
    #[cfg(not(windows))]
    let extensions = vec![String::new()];

    for directory in env::split_paths(&path) {
        for extension in &extensions {
            let name = if extension.is_empty() || program.to_lowercase().ends_with(&extension.to_lowercase()) {
                program.to_string()
            } else {
                format!("{program}{extension}")
            };
            let candidate = directory.join(name);
            if candidate.is_file() {
                return Some(candidate.to_string_lossy().to_string());
            }
        }
    }
    None
}

fn profile(id: &str, label: &str, program: &str, args: &[&str], is_default: bool) -> TerminalProfile {
    let resolved = path_program(program);
    TerminalProfile {
        id: id.into(),
        label: label.into(),
        program: resolved.unwrap_or_else(|| program.into()),
        args: args.iter().map(|arg| (*arg).into()).collect(),
        available: path_program(program).is_some(),
        is_default,
    }
}

#[tauri::command]
pub fn terminal_profiles() -> Vec<TerminalProfile> {
    #[cfg(windows)]
    {
        let powershell = profile("powershell", "PowerShell", "powershell.exe", &["-NoLogo"], true);
        let pwsh = profile("pwsh", "PowerShell 7", "pwsh.exe", &["-NoLogo"], false);
        let cmd = profile("cmd", "Command Prompt (CMD)", "cmd.exe", &["/Q"], false);
        let wsl = profile("wsl", "WSL", "wsl.exe", &[], false);
        return vec![powershell, pwsh, cmd, wsl].into_iter().filter(|item| item.available).collect();
    }

    #[cfg(target_os = "macos")]
    {
        let current = env::var("SHELL").unwrap_or_else(|_| "/bin/zsh".into());
        return vec![
            profile("zsh", "Zsh", "/bin/zsh", &["-l"], current.ends_with("/zsh")),
            profile("bash", "Bash", "/bin/bash", &["-l"], current.ends_with("/bash")),
            profile("sh", "POSIX Shell", "/bin/sh", &[], false),
        ].into_iter().filter(|item| item.available).collect();
    }

    #[cfg(all(unix, not(target_os = "macos")))]
    {
        let current = env::var("SHELL").unwrap_or_else(|_| "/bin/bash".into());
        let mut profiles = vec![
            profile("bash", "Bash", "/bin/bash", &["-l"], current.ends_with("/bash")),
            profile("zsh", "Zsh", "/bin/zsh", &["-l"], current.ends_with("/zsh")),
            profile("fish", "Fish", "/usr/bin/fish", &["-l"], current.ends_with("/fish")),
            profile("sh", "POSIX Shell", "/bin/sh", &[], false),
        ];
        if !current.is_empty() && !profiles.iter().any(|item| item.program == current) {
            profiles.insert(0, TerminalProfile {
                id: "default".into(),
                label: format!("Default ({})", Path::new(&current).file_name().unwrap_or_default().to_string_lossy()),
                available: Path::new(&current).is_file(),
                program: current,
                args: vec!["-l".into()],
                is_default: true,
            });
        }
        return profiles.into_iter().filter(|item| item.available).collect();
    }
}

fn find_profile(id: &str) -> Result<TerminalProfile, String> {
    terminal_profiles().into_iter().find(|item| item.id == id && item.available)
        .ok_or_else(|| format!("Shell profile '{id}' is not available on this system"))
}

#[tauri::command]
pub fn terminal_start(
    profile_id: String,
    cwd: Option<String>,
    state: State<'_, TerminalState>,
) -> Result<u32, String> {
    let selected = find_profile(&profile_id)?;
    let working_directory = match cwd {
        Some(path) if !path.trim().is_empty() => {
            let path = PathBuf::from(path).canonicalize().map_err(|error| format!("Cannot open terminal directory: {error}"))?;
            if !path.is_dir() {
                return Err("Terminal working directory is not a folder".into());
            }
            path
        }
        _ => env::current_dir().map_err(|error| error.to_string())?,
    };

    let pty_system = native_pty_system();
    let pair = pty_system.openpty(PtySize {
        rows: 24,
        cols: 100,
        pixel_width: 0,
        pixel_height: 0,
    }).map_err(|error| format!("Cannot create terminal: {error}"))?;

    let mut command = CommandBuilder::new(&selected.program);
    for arg in &selected.args {
        command.arg(arg);
    }
    command.cwd(&working_directory);
    command.env("TERM", "xterm-256color");
    command.env("COLORTERM", "truecolor");

    let child = pair.slave.spawn_command(command)
        .map_err(|error| format!("Cannot start {}: {error}", selected.label))?;
    let mut reader = pair.master.try_clone_reader()
        .map_err(|error| format!("Cannot read terminal output: {error}"))?;
    let writer = pair.master.take_writer()
        .map_err(|error| format!("Cannot write to terminal: {error}"))?;

    let output_for_reader = Arc::new(Mutex::new(String::new()));
    let reader_output = output_for_reader.clone();

    thread::Builder::new().name("kong-terminal-reader".into()).spawn(move || {
        let mut bytes = [0_u8; 8192];
        loop {
            match reader.read(&mut bytes) {
                Ok(0) => break,
                Ok(count) => {
                    let text = String::from_utf8_lossy(&bytes[..count]);
                    if let Ok(mut buffer) = reader_output.lock() {
                        buffer.push_str(&text);
                        if buffer.len() > MAX_BUFFER_BYTES {
                            let excess = buffer.len() - MAX_BUFFER_BYTES;
                            let trim_at = buffer.char_indices()
                                .find(|(index, _)| *index >= excess)
                                .map(|(index, _)| index)
                                .unwrap_or(buffer.len());
                            buffer.drain(..trim_at);
                        }
                    }
                }
                Err(error) if error.kind() == std::io::ErrorKind::Interrupted => continue,
                Err(_) => break,
            }
        }
    }).map_err(|error| format!("Cannot start terminal reader: {error}"))?;

    let id = state.next_id.fetch_add(1, Ordering::Relaxed).wrapping_add(1);
    let session = TerminalSession {
        master: Mutex::new(pair.master),
        writer: Mutex::new(writer),
        child: Mutex::new(child),
        output: output_for_reader,
    };
    state.sessions.lock().map_err(|_| "Terminal session registry is unavailable".to_string())?
        .insert(id, session);
    Ok(id)
}

#[tauri::command]
pub fn terminal_write(terminal_id: u32, data: String, state: State<'_, TerminalState>) -> Result<(), String> {
    if data.len() > 64 * 1024 {
        return Err("Terminal input exceeds the 64 KB limit".into());
    }
    let sessions = state.sessions.lock().map_err(|_| "Terminal session registry is unavailable".to_string())?;
    let session = sessions.get(&terminal_id).ok_or_else(|| "Terminal session not found".to_string())?;
    let mut writer = session.writer.lock().map_err(|_| "Terminal writer is unavailable".to_string())?;
    writer.write_all(data.as_bytes()).map_err(|error| format!("Cannot write to terminal: {error}"))?;
    writer.flush().map_err(|error| format!("Cannot flush terminal input: {error}"))
}

#[tauri::command]
pub fn terminal_read(terminal_id: u32, state: State<'_, TerminalState>) -> Result<String, String> {
    let sessions = state.sessions.lock().map_err(|_| "Terminal session registry is unavailable".to_string())?;
    let session = sessions.get(&terminal_id).ok_or_else(|| "Terminal session not found".to_string())?;
    let mut output = session.output.lock().map_err(|_| "Terminal output is unavailable".to_string())?;
    Ok(std::mem::take(&mut *output))
}

#[tauri::command]
pub fn terminal_resize(
    terminal_id: u32,
    cols: u16,
    rows: u16,
    state: State<'_, TerminalState>,
) -> Result<(), String> {
    let cols = cols.clamp(2, 500);
    let rows = rows.clamp(2, 200);
    let sessions = state.sessions.lock().map_err(|_| "Terminal session registry is unavailable".to_string())?;
    let session = sessions.get(&terminal_id).ok_or_else(|| "Terminal session not found".to_string())?;
    session.master.lock().map_err(|_| "Terminal PTY is unavailable".to_string())?
        .resize(PtySize { rows, cols, pixel_width: 0, pixel_height: 0 })
        .map_err(|error| format!("Cannot resize terminal: {error}"))
}

#[tauri::command]
pub fn terminal_close(terminal_id: u32, state: State<'_, TerminalState>) -> Result<(), String> {
    let session = state.sessions.lock().map_err(|_| "Terminal session registry is unavailable".to_string())?
        .remove(&terminal_id);
    if let Some(session) = session {
        if let Ok(mut child) = session.child.lock() {
            let _ = child.kill();
        }
    }
    Ok(())
}

impl Drop for TerminalState {
    fn drop(&mut self) {
        if let Ok(sessions) = self.sessions.get_mut() {
            for (_, session) in sessions.drain() {
                if let Ok(mut child) = session.child.lock() {
                    let _ = child.kill();
                }
            }
        }
    }
}
