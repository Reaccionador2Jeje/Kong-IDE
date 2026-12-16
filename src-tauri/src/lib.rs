mod terminal;
mod git;

use std::{
    fs,
    path::{Component, Path, PathBuf},
    sync::Mutex,
};

use serde::Serialize;
use tauri::State;
use terminal::TerminalState;

struct Workspace(Mutex<Option<PathBuf>>);

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct WorkspaceEntry {
    name: String,
    path: String,
    is_dir: bool,
    depth: usize,
}

pub(super) fn workspace_root(state: &State<'_, Workspace>) -> Result<PathBuf, String> {
    state.0.lock().map_err(|_| "Workspace lock is unavailable".to_string())?
        .clone()
        .ok_or_else(|| "Open a project folder first".to_string())
}

fn safe_workspace_path(root: &Path, relative: &str) -> Result<PathBuf, String> {
    let rel = Path::new(relative);
    if rel.as_os_str().is_empty()
        || rel.is_absolute()
        || rel.components().any(|part| matches!(part, Component::ParentDir | Component::RootDir | Component::Prefix(_)))
    {
        return Err("Invalid workspace-relative path".into());
    }

    let joined = root.join(rel);
    let canonical = joined.canonicalize().map_err(|e| format!("Cannot access path: {e}"))?;
    if !canonical.starts_with(root) {
        return Err("The requested path is outside the opened workspace".into());
    }
    Ok(canonical)
}

fn collect_entries(root: &Path, current: &Path, depth: usize, entries: &mut Vec<WorkspaceEntry>) -> Result<(), String> {
    if depth > 8 || entries.len() >= 5000 {
        return Ok(());
    }

    let mut children = fs::read_dir(current)
        .map_err(|e| format!("Cannot read folder {}: {e}", current.display()))?
        .filter_map(Result::ok)
        .collect::<Vec<_>>();
    children.sort_by_key(|entry| {
        let is_file = entry.file_type().map(|kind| kind.is_file()).unwrap_or(true);
        (is_file, entry.file_name().to_string_lossy().to_lowercase())
    });

    for child in children {
        let name = child.file_name().to_string_lossy().to_string();
        if name.starts_with('.') || matches!(name.as_str(), "node_modules" | "target" | "dist" | "build" | ".next") {
            continue;
        }
        let kind = child.file_type().map_err(|e| e.to_string())?;
        if kind.is_symlink() {
            continue;
        }
        let path = child.path();
        let relative = path.strip_prefix(root).map_err(|e| e.to_string())?;
        let relative_string = relative.to_string_lossy().replace('\\', "/");
        entries.push(WorkspaceEntry { name, path: relative_string, is_dir: kind.is_dir(), depth });
        if kind.is_dir() {
            collect_entries(root, &path, depth + 1, entries)?;
        }
        if entries.len() >= 5000 { break; }
    }
    Ok(())
}

#[tauri::command]
fn set_workspace(path: String, state: State<'_, Workspace>) -> Result<String, String> {
    let candidate = PathBuf::from(path).canonicalize().map_err(|e| format!("Cannot open folder: {e}"))?;
    if !candidate.is_dir() { return Err("The selected workspace is not a folder".into()); }
    let display = candidate.display().to_string();
    *state.0.lock().map_err(|_| "Workspace lock is unavailable".to_string())? = Some(candidate);
    Ok(display)
}

#[tauri::command]
fn list_workspace_files(state: State<'_, Workspace>) -> Result<Vec<WorkspaceEntry>, String> {
    let root = workspace_root(&state)?;
    let mut entries = Vec::new();
    collect_entries(&root, &root, 0, &mut entries)?;
    Ok(entries)
}

#[tauri::command]
fn read_workspace_file(path: String, state: State<'_, Workspace>) -> Result<String, String> {
    let root = workspace_root(&state)?;
    let target = safe_workspace_path(&root, &path)?;
    if !target.is_file() { return Err("The selected path is not a file".into()); }
    let metadata = fs::metadata(&target).map_err(|e| e.to_string())?;
    if metadata.len() > 2 * 1024 * 1024 {
        return Err("This file is larger than the 2 MB editor limit".into());
    }
    fs::read_to_string(&target).map_err(|e| format!("Cannot read file: {e}"))
}

#[tauri::command]
fn write_workspace_file(path: String, contents: String, state: State<'_, Workspace>) -> Result<(), String> {
    let root = workspace_root(&state)?;
    let relative = Path::new(&path);
    if relative.as_os_str().is_empty() || relative.is_absolute()
        || relative.components().any(|part| matches!(part, Component::ParentDir | Component::RootDir | Component::Prefix(_)))
    { return Err("Invalid workspace-relative path".into()); }

    let target = root.join(relative);
    let parent = target.parent().ok_or_else(|| "Invalid file path".to_string())?;
    fs::create_dir_all(parent).map_err(|e| format!("Cannot create folder: {e}"))?;
    let canonical_parent = parent.canonicalize().map_err(|e| e.to_string())?;
    if !canonical_parent.starts_with(&root) {
        return Err("The requested path is outside the opened workspace".into());
    }
    if target.exists() {
        let canonical_target = target.canonicalize().map_err(|e| e.to_string())?;
        if !canonical_target.starts_with(&root) { return Err("The requested file is outside the opened workspace".into()); }
    }
    fs::write(target, contents).map_err(|e| format!("Cannot save file: {e}"))
}

pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .manage(Workspace(Mutex::new(None)))
        .manage(TerminalState::default())
        .invoke_handler(tauri::generate_handler![
            set_workspace,
            list_workspace_files,
            read_workspace_file,
            write_workspace_file,
            terminal::terminal_profiles,
            terminal::terminal_start,
            terminal::terminal_write,
            terminal::terminal_read,
            terminal::terminal_resize,
            terminal::terminal_close,
            git::git_status,
            git::git_init,
            git::git_stage,
            git::git_unstage,
            git::git_commit,
            git::git_push,
            git::git_pull,
            git::git_branches,
            git::git_checkout,
            git::git_log,
            git::git_diff
        ])
        .run(tauri::generate_context!())
        .expect("error while running Kong IDE");
}
