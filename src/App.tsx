import { useCallback, useEffect, useMemo, useState } from "react";
import Editor, { loader } from "@monaco-editor/react";
import * as monaco from "monaco-editor";

import { invoke } from "@tauri-apps/api/core";
import { open } from "@tauri-apps/plugin-dialog";
import {
  Activity, Bot, ChevronDown, ChevronRight, CircleHelp, Code2,
  Command, FileCode2, FilePlus2, Files, Folder, FolderOpen,
  GitBranch, Keyboard, Layers3, PanelLeftClose, RefreshCw,
  Save, Search, Settings2, Terminal, X, AlertCircle, CheckCircle2
} from "lucide-react";

loader.config({ monaco });

type WorkspaceTab = "welcome" | "editor" | "opencode";
type WorkspaceEntry = { name: string; path: string; isDir: boolean; depth: number };
type OpenDocument = { path: string; content: string; dirty: boolean };

const languageFor = (path: string) => {
  const ext = path.split(".").pop()?.toLowerCase();
  const languages: Record<string, string> = {
    ts: "typescript", tsx: "typescript", js: "javascript", jsx: "javascript",
    json: "json", md: "markdown", html: "html", css: "css", scss: "scss",
    rs: "rust", py: "python", go: "go", java: "java", c: "c", h: "c",
    cpp: "cpp", hpp: "cpp", sh: "shell", bash: "shell", yml: "yaml",
    yaml: "yaml", toml: "ini", xml: "xml", sql: "sql", kt: "kotlin",
    swift: "swift", php: "php", rb: "ruby"
  };
  return languages[ext ?? ""] ?? "plaintext";
};

export default function App() {
  const [tab, setTab] = useState<WorkspaceTab>("welcome");
  const [showExplorer, setShowExplorer] = useState(true);
  const [showTerminal, setShowTerminal] = useState(true);
  const [workspacePath, setWorkspacePath] = useState("");
  const [entries, setEntries] = useState<WorkspaceEntry[]>([]);
  const [documents, setDocuments] = useState<OpenDocument[]>([]);
  const [activePath, setActivePath] = useState("");
  const [filter, setFilter] = useState("");
  const [notice, setNotice] = useState("Ready to build something big.");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const activeDocument = documents.find(doc => doc.path === activePath);
  const visibleEntries = useMemo(() => {
    if (!filter.trim()) return entries;
    const query = filter.toLowerCase();
    return entries.filter(entry => entry.path.toLowerCase().includes(query));
  }, [entries, filter]);

  const refreshWorkspace = useCallback(async () => {
    if (!workspacePath) return;
    try {
      const result = await invoke<WorkspaceEntry[]>("list_workspace_files");
      setEntries(result);
      setNotice(`Workspace refreshed · ${result.length} items`);
      setError("");
    } catch (cause) {
      setError(String(cause));
    }
  }, [workspacePath]);

  const openWorkspace = useCallback(async () => {
    try {
      const selected = await open({ directory: true, multiple: false, title: "Open a Kong IDE project" });
      if (!selected || Array.isArray(selected)) return;
      if (documents.some(doc => doc.dirty) && !window.confirm("You have unsaved files. Discard those changes and open another project?")) return;
      setBusy(true);
      const canonicalPath = await invoke<string>("set_workspace", { path: selected });
      setWorkspacePath(canonicalPath);
      setDocuments([]);
      setActivePath("");
      const result = await invoke<WorkspaceEntry[]>("list_workspace_files");
      setEntries(result);
      setTab("editor");
      setNotice(`Opened project · ${canonicalPath}`);
      setError("");
    } catch (cause) {
      setError(String(cause));
    } finally {
      setBusy(false);
    }
  }, [documents]);

  const openFile = useCallback(async (path: string) => {
    const existing = documents.find(doc => doc.path === path);
    if (existing) {
      setActivePath(path);
      setTab("editor");
      return;
    }
    try {
      const content = await invoke<string>("read_workspace_file", { path });
      setDocuments(current => [...current, { path, content, dirty: false }]);
      setActivePath(path);
      setTab("editor");
      setError("");
    } catch (cause) {
      setError(String(cause));
    }
  }, [documents]);

  const updateActiveDocument = useCallback((content: string | undefined) => {
    if (content === undefined) return;
    setDocuments(current => current.map(doc =>
      doc.path === activePath ? { ...doc, content, dirty: true } : doc
    ));
  }, [activePath]);

  const saveDocument = useCallback(async (path = activePath) => {
    const document = documents.find(doc => doc.path === path);
    if (!document) return;
    try {
      await invoke("write_workspace_file", { path: document.path, contents: document.content });
      setDocuments(current => current.map(doc => doc.path === path ? { ...doc, dirty: false } : doc));
      setNotice(`Saved · ${path}`);
      setError("");
    } catch (cause) {
      setError(String(cause));
    }
  }, [activePath, documents]);

  const createFile = useCallback(async () => {
    if (!workspacePath) {
      setError("Open a project folder before creating a file.");
      return;
    }
    const name = window.prompt("New file path (relative to the project root):", "src/new-file.ts");
    if (!name?.trim()) return;
    const path = name.trim().replaceAll("\\", "/");
    try {
      await invoke("write_workspace_file", { path, contents: "" });
      await refreshWorkspace();
      await openFile(path);
      setNotice(`Created · ${path}`);
      setError("");
    } catch (cause) {
      setError(String(cause));
    }
  }, [openFile, refreshWorkspace, workspacePath]);

  const closeDocument = (path: string) => {
    const doc = documents.find(item => item.path === path);
    if (doc?.dirty && !window.confirm(`Discard unsaved changes in ${doc.path}?`)) return;
    const remaining = documents.filter(item => item.path !== path);
    setDocuments(remaining);
    if (activePath === path) setActivePath(remaining.at(-1)?.path ?? "");
    if (!remaining.length) setTab(workspacePath ? "welcome" : "welcome");
  };

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const modifier = event.ctrlKey || event.metaKey;
      if (modifier && event.key.toLowerCase() === "s") {
        event.preventDefault();
        void saveDocument();
      }
      if (modifier && event.key.toLowerCase() === "o") {
        event.preventDefault();
        void openWorkspace();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [openWorkspace, saveDocument]);

  return (
    <main className="app-shell">
      <header className="titlebar">
        <div className="brand-lockup">
          <div className="brand-mark"><span>K</span></div>
          <div className="brand-name">KONG <b>IDE</b><small>JUNGLE EDITION</small></div>
        </div>
        <button className="titlebar-center" onClick={openWorkspace}>
          <span className={workspacePath ? "status-dot" : "status-dot muted"} />
          {workspacePath ? workspacePath.split(/[\\/]/).filter(Boolean).at(-1) : "No project open"}
          <ChevronDown size={13}/>
        </button>
        <div className="titlebar-actions">
          <button className="icon-button" title="Open project (Ctrl+O)" onClick={openWorkspace}><FolderOpen size={16}/></button>
          <button className="icon-button" title="Help"><CircleHelp size={16}/></button>
          <button className="icon-button" title="Settings"><Settings2 size={16}/></button>
          <div className="avatar">K</div>
        </div>
      </header>

      <div className="workbench">
        <nav className="activity-rail">
          <button className={showExplorer ? "rail-button active" : "rail-button"} title="Explorer" onClick={() => setShowExplorer(!showExplorer)}><Files/></button>
          <button className="rail-button" title="Search in project" onClick={() => setShowExplorer(true)}><Search/></button>
          <button className="rail-button" title="Source control"><GitBranch/></button>
          <button className="rail-button" title="OpenCode" onClick={() => setTab("opencode")}><Bot/></button>
          <div className="rail-spacer"/>
          <button className="rail-button" title="Extensions"><Layers3/></button>
          <button className="rail-button" title="Keyboard shortcuts"><Keyboard/></button>
          <button className="rail-button" title="Settings"><Settings2/></button>
        </nav>

        {showExplorer && <aside className="explorer">
          <div className="panel-heading"><span>EXPLORER</span><button className="plain-icon" onClick={() => setShowExplorer(false)}><PanelLeftClose size={15}/></button></div>
          <div className="workspace-label"><ChevronDown size={13}/><span>{workspacePath ? workspacePath.split(/[\\/]/).filter(Boolean).at(-1) : "NO WORKSPACE"}</span></div>
          <div className="explorer-toolbar">
            <button onClick={openWorkspace}><FolderOpen size={14}/> Open folder</button>
            <button onClick={createFile} disabled={!workspacePath}><FilePlus2 size={14}/> New file</button>
            <button onClick={refreshWorkspace} disabled={!workspacePath} title="Refresh"><RefreshCw size={13}/></button>
          </div>
          {workspacePath && <div className="explorer-search"><Search size={13}/><input value={filter} onChange={event => setFilter(event.target.value)} placeholder="Filter files..."/></div>}
          <div className="file-tree">
            {!workspacePath && <div className="empty-tree">Open a folder to see your project files.</div>}
            {visibleEntries.map(entry => (
              <button
                key={entry.path}
                className={activePath === entry.path ? "tree-row selected" : "tree-row"}
                style={{ paddingLeft: 9 + entry.depth * 13 }}
                onClick={() => !entry.isDir && openFile(entry.path)}
                disabled={entry.isDir}
                title={entry.path}
              >
                {entry.isDir ? <Folder size={14} className="folder-icon"/> : <FileCode2 size={14}/>}
                <span>{entry.name}</span>
              </button>
            ))}
          </div>
          <div className="explorer-bottom">
            <div className="panel-heading">JUNGLE TOOLS</div>
            <div className="tool-card"><Activity size={15}/><span><b>Workspace engine</b><small>{workspacePath ? `${entries.length} visible items` : "Waiting for a project"}</small></span></div>
          </div>
        </aside>}

        <section className="main-area">
          <div className="tab-strip">
            <button className={tab === "welcome" ? "editor-tab active-tab" : "editor-tab"} onClick={() => setTab("welcome")}><Command size={13}/> Welcome</button>
            {documents.map(doc => (
              <button key={doc.path} className={tab === "editor" && activePath === doc.path ? "editor-tab active-tab" : "editor-tab"} onClick={() => {setActivePath(doc.path);setTab("editor");}}>
                <FileCode2 size={13}/><span>{doc.path.split("/").at(-1)}{doc.dirty ? " •" : ""}</span>
                <span className="tab-close" onClick={event => {event.stopPropagation();closeDocument(doc.path);}}><X size={12}/></span>
              </button>
            ))}
            {tab === "opencode" && <button className="editor-tab active-tab"><Bot size={13}/>OpenCode</button>}
            <div className="tab-spacer"/>
            {activeDocument && <button className="run-button" onClick={() => saveDocument()}><Save size={13}/> Save</button>}
          </div>

          {tab === "welcome" && <div className="welcome-view">
            <div className="welcome-content">
              <div className="hero-kicker"><span/> YOUR DEVELOPMENT JUNGLE</div>
              <div className="hero-title">MAKE IT<br/><em>GORILLA</em><span className="banana">🍌</span></div>
              <p className="hero-copy">A powerful workspace for ambitious builders.<br/>Your ideas. Your tools. Your jungle.</p>
              <div className="welcome-actions">
                <button className="primary-button" onClick={openWorkspace}><FolderOpen size={16}/> Open project</button>
                <button className="secondary-button" onClick={() => setTab("opencode")}><Bot size={16}/> Open OpenCode</button>
              </div>
              <div className="feature-grid">
                <div className="feature-card"><Code2/><b>Monaco Editor</b><small>Professional code editing.</small></div>
                <div className="feature-card"><FolderOpen/><b>Real projects</b><small>Browse and edit local files.</small></div>
                <div className="feature-card"><Terminal/><b>Save instantly</b><small>Ctrl / Cmd + S support.</small></div>
              </div>
              <div className="version-line">KONG IDE <span>0.2.0</span><i/> WORKSPACE ENGINE</div>
            </div>
            <div className="hero-decoration"><div className="orbit orbit-one"/><div className="orbit orbit-two"/><div className="banana-art">🍌</div><div className="gorilla-stamp">K<br/><small>JUNGLE<br/>BUILT</small></div></div>
          </div>}

          {tab === "editor" && activeDocument && <div className="editor-view">
            <div className="breadcrumbs"><span>{workspacePath.split(/[\\/]/).filter(Boolean).at(-1) ?? "workspace"}</span><ChevronRight size={12}/><b>{activeDocument.path}</b>{activeDocument.dirty && <span className="dirty-indicator">Unsaved</span>}</div>
            <div className="monaco-wrap">
              <Editor
                height="100%"
                path={activeDocument.path}
                language={languageFor(activeDocument.path)}
                theme="kong-dark"
                beforeMount={editorMonaco => editorMonaco.editor.defineTheme("kong-dark", {
                  base: "vs-dark", inherit: true, rules: [],
                  colors: {
                    "editor.background": "#171812",
                    "editor.foreground": "#e8e6d8",
                    "editorLineNumber.foreground": "#666756",
                    "editorLineNumber.activeForeground": "#f4c943",
                    "editorCursor.foreground": "#f4c943",
                    "editor.selectionBackground": "#71602766",
                    "editor.lineHighlightBackground": "#ffffff08",
                    "editorIndentGuide.background": "#ffffff10"
                  }
                })}
                value={activeDocument.content}
                onChange={updateActiveDocument}
                options={{
                  automaticLayout: true,
                  minimap: { enabled: true },
                  fontSize: 13,
                  fontFamily: "'DM Mono', 'Cascadia Code', monospace",
                  fontLigatures: true,
                  tabSize: 2,
                  scrollBeyondLastLine: false,
                  smoothScrolling: true,
                  cursorBlinking: "smooth",
                  padding: { top: 14, bottom: 14 },
                  renderLineHighlight: "all",
                  wordWrap: "off"
                }}
              />
            </div>
          </div>}

          {tab === "editor" && !activeDocument && <div className="empty-editor"><Code2 size={28}/><b>Choose a file from Explorer</b><span>Open a project and select a source file to start editing.</span><button className="secondary-button" onClick={openWorkspace}><FolderOpen size={14}/> Open project</button></div>}

          {tab === "opencode" && <div className="opencode-view">
            <div className="opencode-icon"><Bot size={28}/></div>
            <div className="hero-kicker">KONG AI WORKSPACE</div>
            <h1>OpenCode <span>integration</span></h1>
            <p>The agent panel is reserved for the OpenCode runtime bridge. Session management, provider setup and permission-aware tool execution are the next integration milestone.</p>
            <div className="integration-status"><span className="status-dot muted"/> Runtime bridge · not connected yet</div>
            <button className="secondary-button" onClick={() => setTab("welcome")}>Back to workspace</button>
          </div>}

          {showTerminal && <section className="terminal-panel">
            <div className="terminal-heading"><div><button className="terminal-tab active">OUTPUT</button><button className="terminal-tab">PROBLEMS</button><button className="terminal-tab">TERMINAL · COMING NEXT</button></div><button className="icon-button" onClick={() => setShowTerminal(false)}><X size={15}/></button></div>
            <div className="terminal-body">
              {error ? <div className="output-error"><AlertCircle size={14}/>{error}</div> : <div className="output-success"><CheckCircle2 size={14}/>{notice}</div>}
              <div className="terminal-hint">Kong's real process terminal is planned for the next runtime milestone.</div>
            </div>
          </section>}
          <footer className="statusbar"><span><GitBranch size={12}/> main</span><span>{error ? "1 issue" : "0 issues"} <i/> {documents.filter(doc => doc.dirty).length} unsaved</span><span className="status-right">{activeDocument ? languageFor(activeDocument.path).toUpperCase() : "KONG JUNGLE"} <b>●</b> UTF-8</span></footer>
        </section>
      </div>
      {busy && <div className="busy-overlay"><div className="busy-card"><div className="spinner"/><b>Opening your jungle...</b></div></div>}
    </main>
  );
}
