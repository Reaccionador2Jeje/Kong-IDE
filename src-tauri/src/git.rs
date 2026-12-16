use std::{path::{Component, Path}, process::{Command, Output}};
use serde::Serialize;
use tauri::State;

use super::{workspace_root, Workspace};

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct GitFile {
    pub path: String,
    pub index_status: String,
    pub worktree_status: String,
    pub staged: bool,
    pub untracked: bool,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct GitStatus {
    pub available: bool,
    pub is_repository: bool,
    pub branch: String,
    pub upstream: String,
    pub ahead: usize,
    pub behind: usize,
    pub files: Vec<GitFile>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct GitCommit {
    pub hash: String,
    pub subject: String,
    pub author: String,
}

fn run_git(root: &Path, args: &[&str]) -> Result<Output, String> {
    Command::new("git")
        .args(args)
        .current_dir(root)
        .env("GIT_TERMINAL_PROMPT", "0")
        .output()
        .map_err(|error| format!("Git could not be started. Install Git and ensure it is in PATH: {error}"))
}

fn git_text(root: &Path, args: &[&str]) -> Result<String, String> {
    let output = run_git(root, args)?;
    if !output.status.success() {
        let message = String::from_utf8_lossy(&output.stderr).trim().to_string();
        return Err(if message.is_empty() { "Git command failed".into() } else { message });
    }
    Ok(String::from_utf8_lossy(&output.stdout).to_string())
}

fn ensure_repo(root: &Path) -> Result<(), String> {
    let inside = git_text(root, &["rev-parse", "--is-inside-work-tree"])?;
    if inside.trim() != "true" { return Err("The opened folder is not inside a Git repository".into()); }
    Ok(())
}

fn safe_git_path(path: &str) -> Result<&str, String> {
    let value = Path::new(path);
    if path.trim().is_empty() || value.is_absolute()
        || value.components().any(|part| matches!(part, Component::ParentDir | Component::RootDir | Component::Prefix(_)))
    {
        return Err(format!("Invalid repository-relative path: {path}"));
    }
    Ok(path)
}

#[tauri::command]
pub fn git_status(state: State<'_, Workspace>) -> Result<GitStatus, String> {
    let root = workspace_root(&state)?;
    let version = Command::new("git").arg("--version").output();
    if version.is_err() {
        return Ok(GitStatus { available: false, is_repository: false, branch: String::new(), upstream: String::new(), ahead: 0, behind: 0, files: vec![] });
    }
    let check = run_git(&root, &["rev-parse", "--is-inside-work-tree"])?;
    if !check.status.success() {
        return Ok(GitStatus { available: true, is_repository: false, branch: String::new(), upstream: String::new(), ahead: 0, behind: 0, files: vec![] });
    }
    let branch = git_text(&root, &["branch", "--show-current"])?.trim().to_string();
    let upstream = git_text(&root, &["rev-parse", "--abbrev-ref", "--symbolic-full-name", "@{upstream}"]).unwrap_or_default().trim().to_string();
    let counts = git_text(&root, &["rev-list", "--left-right", "--count", "HEAD...@{upstream}"]).unwrap_or_default();
    let mut ahead = 0;
    let mut behind = 0;
    if let Some((left, right)) = counts.trim().split_once('\t') {
        ahead = left.parse().unwrap_or(0);
        behind = right.parse().unwrap_or(0);
    }
    let raw = git_text(&root, &["status", "--porcelain=v1", "--untracked-files=all"])?;
    let files = raw.lines().filter_map(|line| {
        if line.len() < 4 { return None; }
        let index_status = line.get(0..1)?.to_string();
        let worktree_status = line.get(1..2)?.to_string();
        let path = line.get(3..)?.to_string();
        Some(GitFile {
            staged: index_status != " " && index_status != "?",
            untracked: index_status == "?" && worktree_status == "?",
            index_status,
            worktree_status,
            path,
        })
    }).collect();
    Ok(GitStatus { available: true, is_repository: true, branch, upstream, ahead, behind, files })
}

#[tauri::command]
pub fn git_init(state: State<'_, Workspace>) -> Result<(), String> {
    let root = workspace_root(&state)?;
    git_text(&root, &["init"])?;
    Ok(())
}

#[tauri::command]
pub fn git_stage(paths: Vec<String>, state: State<'_, Workspace>) -> Result<(), String> {
    let root = workspace_root(&state)?;
    ensure_repo(&root)?;
    if paths.is_empty() {
        git_text(&root, &["add", "-A"])?;
    } else {
        for path in &paths { safe_git_path(path)?; }
        let mut args = vec!["add", "--"];
        args.extend(paths.iter().map(String::as_str));
        git_text(&root, &args)?;
    }
    Ok(())
}

#[tauri::command]
pub fn git_unstage(paths: Vec<String>, state: State<'_, Workspace>) -> Result<(), String> {
    let root = workspace_root(&state)?;
    ensure_repo(&root)?;
    if paths.is_empty() {
        git_text(&root, &["reset", "HEAD"])?;
    } else {
        for path in &paths { safe_git_path(path)?; }
        let mut args = vec!["reset", "HEAD", "--"];
        args.extend(paths.iter().map(String::as_str));
        git_text(&root, &args)?;
    }
    Ok(())
}

#[tauri::command]
pub fn git_commit(message: String, state: State<'_, Workspace>) -> Result<String, String> {
    let root = workspace_root(&state)?;
    ensure_repo(&root)?;
    let message = message.trim();
    if message.is_empty() { return Err("Write a commit message first".into()); }
    if message.len() > 500 { return Err("Commit message must be 500 characters or fewer".into()); }
    git_text(&root, &["commit", "-m", message])?;
    git_text(&root, &["rev-parse", "--short", "HEAD"]).map(|hash| hash.trim().to_string())
}

#[tauri::command]
pub fn git_push(state: State<'_, Workspace>) -> Result<(), String> {
    let root = workspace_root(&state)?;
    ensure_repo(&root)?;
    let branch = git_text(&root, &["branch", "--show-current"])?;
    if branch.is_empty() { return Err("Checkout a branch before pushing".into()); }
    git_text(&root, &["push", "--set-upstream", "origin", &branch])?;
    Ok(())
}

#[tauri::command]
pub fn git_pull(state: State<'_, Workspace>) -> Result<(), String> {
    let root = workspace_root(&state)?;
    ensure_repo(&root)?;
    git_text(&root, &["pull", "--ff-only"])
        .map(|_| ())
        .map_err(|error| format!("Pull failed. Kong uses fast-forward-only pulls to avoid silently creating merge commits: {error}"))
}

#[tauri::command]
pub fn git_branches(state: State<'_, Workspace>) -> Result<Vec<String>, String> {
    let root = workspace_root(&state)?;
    ensure_repo(&root)?;
    let output = git_text(&root, &["branch", "--format=%(refname:short)"])?;
    Ok(output.lines().map(str::trim).filter(|line| !line.is_empty()).map(str::to_string).collect())
}

#[tauri::command]
pub fn git_checkout(branch: String, state: State<'_, Workspace>) -> Result<(), String> {
    let root = workspace_root(&state)?;
    ensure_repo(&root)?;
    let branch = branch.trim();
    if branch.is_empty() || branch.starts_with('-') || branch.contains(['\\n', '\\r', '\\0']) {
        return Err("Invalid branch name".into());
    }
    git_text(&root, &["switch", branch])?;
    Ok(())
}

#[tauri::command]
pub fn git_log(state: State<'_, Workspace>) -> Result<Vec<GitCommit>, String> {
    let root = workspace_root(&state)?;
    ensure_repo(&root)?;
    let output = git_text(&root, &["log", "-8", "--pretty=format:%h%x09%s%x09%an"])?;
    Ok(output.lines().filter_map(|line| {
        let mut parts = line.splitn(3, '\t');
        Some(GitCommit { hash: parts.next()?.into(), subject: parts.next()?.into(), author: parts.next()?.into() })
    }).collect())
}

#[tauri::command]
pub fn git_diff(path: Option<String>, state: State<'_, Workspace>) -> Result<String, String> {
    let root = workspace_root(&state)?;
    ensure_repo(&root)?;
    match path {
        Some(path) => {
            safe_git_path(&path)?;
            git_text(&root, &["diff", "--no-ext-diff", "HEAD", "--", &path])
        }
        None => git_text(&root, &["diff", "--no-ext-diff", "HEAD"]),
    }
}
