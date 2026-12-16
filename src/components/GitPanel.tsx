import { useCallback, useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { ArrowDown, ArrowUp, Check, ChevronDown, CircleAlert, Clock3, GitBranch, GitCommit, GitFork, Plus, RefreshCw, RotateCcw } from "lucide-react";

type GitFile = { path: string; indexStatus: string; worktreeStatus: string; staged: boolean; untracked: boolean };
type GitStatus = { available: boolean; isRepository: boolean; branch: string; upstream: string; ahead: number; behind: number; files: GitFile[] };
type GitCommit = { hash: string; subject: string; author: string };

type Props = { cwd: string };

export default function GitPanel({ cwd }: Props) {
  const [status, setStatus] = useState<GitStatus | null>(null);
  const [branches, setBranches] = useState<string[]>([]);
  const [commits, setCommits] = useState<GitCommit[]>([]);
  const [diff, setDiff] = useState("");
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [showDiff, setShowDiff] = useState(false);

  const refresh = useCallback(async () => {
    if (!cwd) return;
    try {
      const next = await invoke<GitStatus>("git_status");
      setStatus(next);
      if (next.isRepository) {
        const [nextBranches, nextCommits] = await Promise.all([
          invoke<string[]>("git_branches"),
          invoke<GitCommit[]>("git_log")
        ]);
        setBranches(nextBranches);
        setCommits(nextCommits);
      } else {
        setBranches([]);
        setCommits([]);
      }
      setError("");
    } catch (cause) {
      setError(String(cause));
    }
  }, [cwd]);

  useEffect(() => { void refresh(); }, [refresh]);

  const perform = async (action: () => Promise<unknown>, success: string) => {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await action();
      setNotice(success);
      await refresh();
    } catch (cause) {
      setError(String(cause));
    } finally {
      setBusy(false);
    }
  };

  const stage = (path?: string) => perform(
    () => invoke("git_stage", { paths: path ? [path] : [] }),
    path ? "File staged" : "All changes staged"
  );

  const unstage = (path?: string) => perform(
    () => invoke("git_unstage", { paths: path ? [path] : [] }),
    path ? "File unstaged" : "All changes unstaged"
  );

  const commit = async () => {
    if (!message.trim()) { setError("Write a commit message first."); return; }
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const hash = await invoke<string>("git_commit", { message });
      setMessage("");
      setNotice("Commit created · " + hash);
      await refresh();
    } catch (cause) {
      setError(String(cause));
    } finally {
      setBusy(false);
    }
  };

  const openDiff = async (path?: string) => {
    setShowDiff(true);
    try {
      const value = await invoke<string>("git_diff", { path: path ?? null });
      setDiff(value || "No diff available. Stage or modify files to see changes.");
    } catch (cause) { setError(String(cause)); }
  };

  if (!cwd) return <div className="git-empty"><GitBranch size={30}/><b>No project opened</b><span>Open a project folder to use Git.</span></div>;
  if (status && !status.available) return <div className="git-empty"><CircleAlert size={30}/><b>Git was not found</b><span>Install Git and restart Kong IDE.</span></div>;
  if (status && !status.isRepository) return (
    <section className="git-workbench">
      <header className="git-topbar"><div><GitBranch size={16}/> SOURCE CONTROL</div><button className="icon-button" onClick={() => void refresh()}><RefreshCw size={14}/></button></header>
      <div className="git-empty"><GitFork size={32}/><b>This folder is not a Git repository</b><span>Initialize Git here to start tracking your project.</span><button className="primary-button" disabled={busy} onClick={() => void perform(() => invoke("git_init"), "Git repository initialized")}><Plus size={14}/> Initialize repository</button></div>
      {error && <div className="git-message error">{error}</div>}
    </section>
  );

  const staged = status?.files.filter(file => file.staged) ?? [];
  const changes = status?.files.filter(file => !file.staged) ?? [];

  return (
    <section className="git-workbench">
      <header className="git-topbar">
        <div><GitBranch size={16}/> SOURCE CONTROL <span className="git-branch-name">{status?.branch || "detached HEAD"}</span></div>
        <div className="git-actions">
          <button className="icon-button" title="Pull (fast-forward only)" disabled={busy || !status?.upstream} onClick={() => void perform(() => invoke("git_pull"), "Pulled latest changes")}><ArrowDown size={14}/></button>
          <button className="icon-button" title="Push" disabled={busy} onClick={() => void perform(() => invoke("git_push"), "Pushed branch to origin")}><ArrowUp size={14}/></button>
          <button className="icon-button" title="Refresh" disabled={busy} onClick={() => void refresh()}><RefreshCw size={14}/></button>
        </div>
      </header>

      <div className="git-branch-row">
        <GitBranch size={13}/>
        <select value={status?.branch ?? ""} disabled={busy || !branches.length} onChange={event => void perform(() => invoke("git_checkout", { branch: event.target.value }), "Switched branch")} aria-label="Current Git branch">
          {branches.map(branch => <option key={branch} value={branch}>{branch}</option>)}
        </select>
        <span>{status?.ahead ? `↑${status.ahead}` : ""}{status?.behind ? ` ↓${status.behind}` : ""}</span>
      </div>

      <div className="git-commit-box">
        <textarea value={message} onChange={event => setMessage(event.target.value)} placeholder="Commit message…" rows={2} maxLength={500}/>
        <button className="primary-button" disabled={busy || !staged.length || !message.trim()} onClick={() => void commit()}><GitCommit size={14}/> Commit ({staged.length})</button>
      </div>

      <div className="git-section">
        <div className="git-section-heading"><b>STAGED CHANGES</b><span>{staged.length}</span><button disabled={busy || !staged.length} onClick={() => void unstage()}>Unstage all</button></div>
        {!staged.length && <div className="git-muted">No staged changes.</div>}
        {staged.map(file => <div className="git-file-row" key={file.path}><span className="git-file-status">{file.indexStatus}</span><button className="git-file-name" onClick={() => void openDiff(file.path)}>{file.path}</button><button title="Unstage" onClick={() => void unstage(file.path)}><RotateCcw size={13}/></button></div>)}
      </div>

      <div className="git-section">
        <div className="git-section-heading"><b>CHANGES</b><span>{changes.length}</span><button disabled={busy || !changes.length} onClick={() => void stage()}>Stage all</button></div>
        {!changes.length && <div className="git-muted">Working tree clean.</div>}
        {changes.map(file => <div className="git-file-row" key={file.path}><span className="git-file-status">{file.untracked ? "?" : file.worktreeStatus}</span><button className="git-file-name" onClick={() => void openDiff(file.path)}>{file.path}</button><button title="Stage" onClick={() => void stage(file.path)}><Plus size={14}/></button></div>)}
      </div>

      <div className="git-section">
        <div className="git-section-heading"><b>RECENT COMMITS</b><span>{commits.length}</span></div>
        {commits.map(item => <div className="git-commit-row" key={item.hash}><code>{item.hash}</code><span>{item.subject}</span><small>{item.author}</small></div>)}
      </div>

      {showDiff && <div className="git-diff-view"><div className="git-section-heading"><b>DIFF</b><button onClick={() => setShowDiff(false)}>Close</button></div><pre>{diff}</pre></div>}
      {(error || notice) && <div className={error ? "git-message error" : "git-message"}>{error || notice}</div>}
      {busy && <div className="git-busy">Working with Git…</div>}
    </section>
  );
}
