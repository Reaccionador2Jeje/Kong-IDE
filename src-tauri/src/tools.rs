use super::{workspace_root, safe_workspace_path, Workspace};
use serde::Serialize;
use std::{
    collections::HashMap, io::{Read, Write},
    process::{Child, Command, Stdio}, sync::{Arc, Mutex}, thread,
};
use tauri::{Emitter, State};

const MAX_OUTPUT: usize = 256 * 1024;
#[derive(Default)]
pub struct Processes(Mutex<HashMap<String, Session>>);
struct Session {
    child: Child,
    output: Arc<Mutex<String>>,
    readers: Vec<thread::JoinHandle<()>>,
}
impl Drop for Session {
    fn drop(&mut self) {
        let _ = self.child.kill();
        let _ = self.child.wait();
    }
}
fn read_output(mut pipe: impl Read + Send + 'static, output: Arc<Mutex<String>>) -> thread::JoinHandle<()> {
    thread::spawn(move || {
        let mut bytes = [0u8; 4096];
        while let Ok(n) = pipe.read(&mut bytes) {
            if n == 0 { break; }
            if let Ok(mut out) = output.lock() {
                out.push_str(&String::from_utf8_lossy(&bytes[..n]));
                if out.len() > MAX_OUTPUT {
                    let mut cut = out.len() - MAX_OUTPUT;
                    while !out.is_char_boundary(cut) { cut += 1; }
                    out.drain(..cut);
                }
            }
        }
    })
}
fn shell() -> Command {
    #[cfg(windows)]
    { let mut c = Command::new("cmd.exe"); c.arg("/Q"); c }
    #[cfg(not(windows))]
    { Command::new("/bin/sh") }
}
#[tauri::command]
pub fn start_process(id: String, kind: String, args: Vec<String>, state: State<'_, Workspace>, processes: State<'_, Processes>) -> Result<(), String> {
    let root = workspace_root(&state)?;
    let mut command = match kind.as_str() {
        "shell" => shell(),
        "opencode" => { let mut c = Command::new("opencode"); c.arg("run").args(&args); c },
        "python-debug" => {
            let path = args.first().ok_or("Select a Python script")?;
            let file = safe_workspace_path(&root, path)?;
            if !file.is_file() || file.extension().and_then(|s| s.to_str()) != Some("py") { return Err("Select a .py file".into()); }
            let mut c = Command::new(if cfg!(windows) { "python" } else { "python3" });
            c.args(["-u", "-m", "pdb"]).arg(file).args(&args[1..]); c
        },
        "task" => {
            let (program, arguments) = args.split_first().ok_or("Task requires a program")?;
            let mut c = Command::new(program); c.args(arguments); c
        },
        _ => return Err("Unknown process type".into()),
    };
    let mut sessions = processes.0.lock().map_err(|e| e.to_string())?;
    if sessions.contains_key(&id) { return Err("Session already exists".into()); }
    if sessions.len() >= 12 { return Err("Close a session before opening another (limit 12)".into()); }
    let mut child = command.current_dir(root).stdin(Stdio::piped()).stdout(Stdio::piped()).stderr(Stdio::piped())
        .spawn().map_err(|e| format!("Cannot start {kind}: {e}"))?;
    let output = Arc::new(Mutex::new(String::new()));
    let stdout = child.stdout.take().ok_or("Missing stdout")?;
    let stderr = child.stderr.take().ok_or("Missing stderr")?;
    let readers = vec![read_output(stdout, output.clone()), read_output(stderr, output.clone())];
    sessions.insert(id, Session { child, output, readers });
    Ok(())
}
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ProcessSnapshot { output: String, running: bool, exit_code: Option<i32> }
#[tauri::command]
pub fn poll_process(id: String, processes: State<'_, Processes>) -> Result<ProcessSnapshot, String> {
    let mut sessions = processes.0.lock().map_err(|e| e.to_string())?;
    let s = sessions.get_mut(&id).ok_or("Unknown session")?;
    let status = s.child.try_wait().map_err(|e| e.to_string())?;
    let running = status.is_none() || s.readers.iter().any(|reader| !reader.is_finished());
    let output = s.output.lock().map_err(|e| e.to_string())?.clone();
    Ok(ProcessSnapshot { output, running, exit_code: status.and_then(|s| s.code()) })
}
#[tauri::command]
pub async fn send_process(id: String, input: String, processes: State<'_, Processes>) -> Result<(), String> {
    // Input is intentionally a line-oriented shell/CLI stream, not a PTY.
    let mut sessions = processes.0.lock().map_err(|e| e.to_string())?;
    let s = sessions.get_mut(&id).ok_or("Unknown session")?;
    let stdin = s.child.stdin.as_mut().ok_or("Process input is closed")?;
    if input.len() > 8192 { return Err("Input line exceeds 8 KB".into()); }
    stdin.write_all(format!("{input}\n").as_bytes()).map_err(|e| e.to_string())?;
    stdin.flush().map_err(|e| e.to_string())
}
#[tauri::command]
pub fn close_process(id: String, processes: State<'_, Processes>) -> Result<(), String> {
    processes.0.lock().map_err(|e| e.to_string())?.remove(&id);
    Ok(())
}

#[derive(Serialize)]
pub struct GitResult { output: String, ok: bool }
fn git_args(action: &str, value: &str) -> Result<Vec<String>, String> {
    let args: Vec<&str> = match action {
        "status" => vec!["status", "--short", "--branch"],
        "diff" => vec!["diff", "--no-ext-diff", "--"],
        "staged" => vec!["diff", "--cached", "--no-ext-diff"],
        "log" => vec!["log", "-30", "--oneline", "--decorate"],
        "branches" => vec!["branch", "--list", "--all"],
        "stage" if !value.is_empty() => vec!["add", "--", value],
        "unstage" if !value.is_empty() => vec!["restore", "--staged", "--", value],
        "commit" if !value.trim().is_empty() => vec!["commit", "-m", value],
        "checkout" if !value.starts_with('-') && !value.is_empty() => vec!["switch", value],
        "new-branch" if !value.starts_with('-') && !value.is_empty() => vec!["switch", "-c", value],
        "pull" => vec!["pull", "--ff-only"],
        "push" => vec!["push"],
        "init" => vec!["init"],
        _ => return Err("Invalid Git action or missing argument".into()),
    };
    Ok(args.into_iter().map(str::to_owned).collect())
}
#[tauri::command]
pub async fn git_action(action: String, value: String, state: State<'_, Workspace>) -> Result<GitResult, String> {
    let root = workspace_root(&state)?;
    let args = git_args(&action, &value)?;
    tauri::async_runtime::spawn_blocking(move || {
        let out = Command::new("git").args(args).current_dir(root)
            .env("GIT_TERMINAL_PROMPT", "0").stdin(Stdio::null()).output().map_err(|e| e.to_string())?;
        let output = format!("{}{}", String::from_utf8_lossy(&out.stdout), String::from_utf8_lossy(&out.stderr));
        Ok(GitResult { output: output.chars().take(MAX_OUTPUT).collect(), ok: out.status.success() })
    }).await.map_err(|e| e.to_string())?
}
#[derive(Serialize)]
pub struct SearchHit { path: String, line: usize, text: String }
#[tauri::command]
pub async fn search_workspace(query: String, state: State<'_, Workspace>) -> Result<Vec<SearchHit>, String> {
    let root = workspace_root(&state)?;
    if query.trim().is_empty() { return Ok(vec![]); }
    tauri::async_runtime::spawn_blocking(move || {
        let mut entries = Vec::new();
        super::collect_entries(&root, &root, 0, &mut entries)?;
        let query = query.to_lowercase();
        let mut hits = Vec::new();
        for entry in entries.into_iter().filter(|e| !e.is_dir) {
            let Ok(path) = safe_workspace_path(&root, &entry.path) else { continue };
            if !path.metadata().map(|m| m.is_file() && m.len() <= 2_000_000).unwrap_or(false) { continue; }
            let Ok(content) = std::fs::read_to_string(path) else { continue };
            for (index, line) in content.lines().enumerate() {
                if line.to_lowercase().contains(&query) {
                    hits.push(SearchHit { path: entry.path.clone(), line: index + 1, text: line.chars().take(300).collect() });
                    if hits.len() >= 500 { return Ok(hits); }
                }
            }
        }
        Ok(hits)
    }).await.map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn remote_request(app: tauri::AppHandle, endpoint: String, token: String, action: String, id: String, session_id: String, command: String, request_id: String) -> Result<String, String> {
    let base = reqwest::Url::parse(&endpoint).map_err(|e| e.to_string())?;
    if base.scheme() != "https" || base.host_str().is_none() || !base.username().is_empty() || base.password().is_some() || base.query().is_some() || base.fragment().is_some() {
        return Err("Use an HTTPS Worker URL without credentials, query or fragment".into());
    }
    if !id.chars().all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_') { return Err("Invalid sandbox id".into()); }
    let client = reqwest::Client::builder().timeout(std::time::Duration::from_secs(120))
        .redirect(reqwest::redirect::Policy::none()).build().map_err(|e| e.to_string())?;
    let base = base.as_str().trim_end_matches('/');
    let (method, route, body) = match action.as_str() {
        "health" => (reqwest::Method::GET, "/health".into(), None),
        "create" => (reqwest::Method::POST, "/api/sandboxes".into(), Some(serde_json::json!({"name":"Kong IDE","timeoutSeconds":1800}))),
        "status" if !id.is_empty() => (reqwest::Method::GET, format!("/api/sandboxes/{id}"), None),
        "delete" if !id.is_empty() => (reqwest::Method::DELETE, format!("/api/sandboxes/{id}"), None),
        "exec" if !id.is_empty() && !session_id.is_empty() => (reqwest::Method::POST, format!("/api/sandboxes/{id}/exec"), Some(serde_json::json!({"sessionId":session_id,"command":command,"cwd":"/workspace","timeoutMs":30000}))),
        _ => return Err("Invalid remote action or no active sandbox".into()),
    };
    let mut request = client.request(method, format!("{base}{route}"));
    if action != "health" { request = request.bearer_auth(token); }
    if let Some(body) = body { request = request.json(&body); }
    let mut response = request.send().await.map_err(|e| e.to_string())?;
    let status = response.status();
    let mut data = Vec::new();
    while let Some(chunk) = response.chunk().await.map_err(|e| e.to_string())? {
        if action == "exec" && status.is_success() {
            let _ = app.emit("kong-remote-output", serde_json::json!({"requestId":request_id,"chunk":String::from_utf8_lossy(&chunk)}));
        }
        if data.len() + chunk.len() <= MAX_OUTPUT { data.extend_from_slice(&chunk); }
    }
    let output = String::from_utf8_lossy(&data).into_owned();
    if !status.is_success() { return Err(format!("HTTP {status}: {output}")); }
    Ok(output)
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test] fn git_path_is_literal() { assert_eq!(git_args("stage", "--help").unwrap(), vec!["add", "--", "--help"]); }
    #[test] fn rejects_branch_options() { assert!(git_args("checkout", "--discard-changes").is_err()); }
    #[test] fn rejects_unknown_actions() { assert!(git_args("reset", "--hard").is_err()); }
}
