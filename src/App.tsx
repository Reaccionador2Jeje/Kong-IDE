import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Editor, { loader } from "@monaco-editor/react";
import * as monaco from "monaco-editor";
import EditorWorker from "monaco-editor/esm/vs/editor/editor.worker?worker";
import JsonWorker from "monaco-editor/esm/vs/language/json/json.worker?worker";
import CssWorker from "monaco-editor/esm/vs/language/css/css.worker?worker";
import HtmlWorker from "monaco-editor/esm/vs/language/html/html.worker?worker";
import TsWorker from "monaco-editor/esm/vs/language/typescript/ts.worker?worker";

self.MonacoEnvironment = {
  getWorker(_id: string, label: string) {
    if (label === "json") return new JsonWorker();
    if (["css","scss","less"].includes(label)) return new CssWorker();
    if (["html","handlebars","razor"].includes(label)) return new HtmlWorker();
    if (["typescript","javascript"].includes(label)) return new TsWorker();
    return new EditorWorker();
  }
};

import { invoke } from "@tauri-apps/api/core";
import { open } from "@tauri-apps/plugin-dialog";
import {
  Activity, Bot, ChevronDown, ChevronRight, CircleHelp, Code2,
  Command, FileCode2, FilePlus2, Files, Folder, FolderOpen,
  GitBranch, Keyboard, Layers3, PanelLeftClose, RefreshCw,
  Save, Search, Settings2, Terminal, X, AlertCircle, CheckCircle2
} from "lucide-react";

import { PtyConsole } from "./PtyConsole";
import { QuickPalette, type QuickItem } from "./QuickPalette";
import { ProcessConsole, ToolPanel, type ToolView, type ProcessRequest } from "./Tools";

loader.config({ monaco });

type WorkspaceTab = "welcome" | "editor" | ToolView;
type WorkspaceEntry = { name: string; path: string; isDir: boolean; depth: number };
type OpenDocument = { path: string; content: string; savedContent: string; dirty: boolean };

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

  const [terminalMode, setTerminalMode] = useState<"output" | "problems" | "terminal" | "processes">("terminal");
  const [collapsed,setCollapsed]=useState<Set<string>>(new Set());
  const [palette,setPalette]=useState<"files"|"commands"|null>(null);
  const [treeContext,setTreeContext]=useState<WorkspaceEntry|null>(null);
  const [trashItems,setTrashItems]=useState<{id:string;original:string}[]|null>(null);
  const [recent,setRecent]=useState<string[]>(()=>{try{const v:unknown=JSON.parse(localStorage.getItem("kong.recent")??"[]");return Array.isArray(v)?v.filter((x):x is string=>typeof x==="string").slice(0,8):[];}catch{return [];}});
  const [showOutline,setShowOutline]=useState(true);
  const [processRequest, setProcessRequest] = useState<(ProcessRequest & {nonce:string}) | null>(null);
  const [fontSize, setFontSize] = useState(()=>Math.max(10,Math.min(30,Number(localStorage.getItem("kong.fontSize"))||13)));
  const [minimap, setMinimap] = useState(()=>localStorage.getItem("kong.minimap")!=="false");
  const [wrap, setWrap] = useState(()=>localStorage.getItem("kong.wrap")==="true");
  useEffect(()=>{localStorage.setItem("kong.fontSize",String(fontSize));localStorage.setItem("kong.minimap",String(minimap));localStorage.setItem("kong.wrap",String(wrap));},[fontSize,minimap,wrap]);
  const [problems, setProblems] = useState<monaco.editor.IMarker[]>([]);
  const editorRef = useRef<monaco.editor.IStandaloneCodeEditor | null>(null);
  const targetLine = useRef<number | null>(null);
  const launch = (spec: ProcessRequest) => {
    setProcessRequest({ ...spec, nonce: crypto.randomUUID() });
    setShowTerminal(true); setTerminalMode("processes");
  };
  const activeDocument = documents.find(doc => doc.path === activePath);
  useEffect(() => {
    if(tab !== "editor" || !targetLine.current) return;
    const frame = requestAnimationFrame(() => {
      const line = targetLine.current;
      if (line && editorRef.current) { editorRef.current.revealLineInCenter(line); editorRef.current.setPosition({lineNumber:line,column:1}); targetLine.current=null; }
    });
    return () => cancelAnimationFrame(frame);
  }, [activePath, tab]);
  const visibleEntries = useMemo(() => {
    if (!filter.trim()) return entries.filter(e=>!Array.from(collapsed).some(path=>e.path.startsWith(path+"/")));
    const query = filter.toLowerCase();
    return entries.filter(entry => entry.path.toLowerCase().includes(query));
  }, [entries, filter, collapsed]);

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

  const openWorkspace = useCallback(async (recentPath?: string) => {
    try {
      const selected = recentPath ?? await open({ directory: true, multiple: false, title: "Open a Kong IDE project" });
      if (!selected || Array.isArray(selected)) return;
      if (documents.some(doc => doc.dirty) && !window.confirm("You have unsaved files. Discard those changes and open another project?")) return;
      setBusy(true);
      const canonicalPath = await invoke<string>("set_workspace", { path: selected });
      setProcessRequest(null); setProblems([]);
      setWorkspacePath(canonicalPath);setCollapsed(new Set());setFilter("");setTreeContext(null);setTrashItems(null);
      setRecent(previous=>{const next=[canonicalPath,...previous.filter(p=>p!==canonicalPath)].slice(0,8);localStorage.setItem("kong.recent",JSON.stringify(next));return next;});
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

  const openFile = useCallback(async (path: string, line?: number) => {
    if (line) targetLine.current = line;
    const existing = documents.find(doc => doc.path === path);
    if (existing) {
      if (line && tab === "editor" && path === activePath && editorRef.current) { editorRef.current.revealLineInCenter(line); editorRef.current.setPosition({lineNumber:line,column:1}); targetLine.current=null; }
      setActivePath(path);
      setTab("editor");
      return;
    }
    try {
      const content = await invoke<string>("read_workspace_file", { path });
      setDocuments(current => current.some(doc => doc.path === path) ? current : [...current, { path, content, savedContent: content, dirty: false }]);
      setActivePath(path);
      setTab("editor");
      setError("");
    } catch (cause) {
      setError(String(cause));
    }
  }, [documents, activePath, tab]);

  const updateActiveDocument = useCallback((content: string | undefined) => {
    if (content === undefined) return;
    setDocuments(current => current.map(doc =>
      doc.path === activePath ? { ...doc, content, dirty: content!==doc.savedContent } : doc
    ));
  }, [activePath]);

  const saveDocument = useCallback(async (path = activePath) => {
    const document = documents.find(doc => doc.path === path);
    if (!document) return;
    try {
      await invoke("write_workspace_file", { path: document.path, contents: document.content, expectedContents: document.savedContent });
      setDocuments(current => current.map(doc => doc.path === path ? { ...doc, savedContent: document.content, dirty: doc.content !== document.content } : doc));
      setNotice(`Saved · ${path}`);
      setError("");
    } catch (cause) {
      setError(String(cause));
    }
  }, [activePath, documents]);

  const saveAll = useCallback(async () => {for (const doc of documents.filter(d=>d.dirty))await saveDocument(doc.path);},[documents,saveDocument]);
  const createFile = useCallback(async () => {
    if (!workspacePath) {
      setError("Open a project folder before creating a file.");
      return;
    }
    const name = window.prompt("New file path (relative to the project root):", "src/new-file.ts");
    if (!name?.trim()) return;
    const path = name.trim().replaceAll("\\", "/");
    try {
      await invoke("create_workspace_file", { path });
      await refreshWorkspace();
      await openFile(path);
      setNotice(`Created · ${path}`);
      setError("");
    } catch (cause) {
      setError(String(cause));
    }
  }, [openFile, refreshWorkspace, workspacePath]);

  const createFolder = async () => {
    const path=window.prompt("New folder path (existing parent):","src/new-folder"); if(!path?.trim())return;
    try{await invoke("make_workspace_folder",{path:path.trim()});await refreshWorkspace();}catch(e){setError(String(e));}
  };
  async function fileAction(entry:WorkspaceEntry, action:"move"|"trash") {
    setTreeContext(null);
    const affected=documents.filter(d=>d.path===entry.path||d.path.startsWith(entry.path+"/"));
    if(affected.some(d=>d.dirty)){setError("Save or close affected unsaved tabs before moving files.");return;}
    try {
      if(action==="move"){
        const newPath=window.prompt("Move or rename to (relative to project):",entry.path)?.trim().replaceAll("\\","/");
        if(!newPath||newPath===entry.path)return;
        await invoke("move_workspace_entry",{path:entry.path,newPath});
        const rename=(p:string)=>p===entry.path||p.startsWith(entry.path+"/")?newPath+p.slice(entry.path.length):p;
        setDocuments(v=>v.map(d=>({...d,path:rename(d.path)})));setActivePath(p=>rename(p));setNotice("Moved · "+newPath);
      }else{
        if(!window.confirm("Move "+entry.path+" to the project recycle folder (.kong-trash)?"))return;
        const trash=await invoke<string>("trash_workspace_entry",{path:entry.path});
        setDocuments(v=>v.filter(d=>!affected.some(a=>a.path===d.path)));if(affected.some(a=>a.path===activePath))setActivePath("");
        setNotice("Moved to "+trash+" (restore using Project recycle folder)");
      }
      await refreshWorkspace();
    }catch(e){setError(String(e));}
  }
  const openTrash=async()=>{try{setTrashItems(await invoke<{id:string;original:string}[]>("list_workspace_trash"));}catch(e){setError(String(e));setTerminalMode("output");}};
  const restoreTrash=async(id:string)=>{try{await invoke("restore_workspace_trash",{id});await refreshWorkspace();await openTrash();}catch(e){window.alert(String(e));}};
  function runFile(){
    if(!activeDocument||activeDocument.dirty){setError("Save the active file before running.");setShowTerminal(true);setTerminalMode("output");return;}
    const path=activeDocument.path, ext=path.split(".").pop()?.toLowerCase();
    const program=ext==="py"?(navigator.userAgent.includes("Windows")?"python":"python3"):ext==="js"||ext==="mjs"||ext==="cjs"?"node":ext==="sh"?"sh":ext==="rs"?"cargo":"";
    if(!program){setError("No built-in runner for this type. Use Terminal or a task extension.");setShowTerminal(true);setTerminalMode("output");return;}
    if(window.confirm("Run "+path+" in this project?"))launch({kind:"task",label:"Run "+path.split("/").at(-1),args:program==="cargo"?["cargo","run"]:[program,path]});
  }
  const outline=useMemo(()=>{
    if(!activeDocument)return [];
    return activeDocument.content.split("\n").flatMap((line,index)=>{
      const m=line.match(/^\s*(?:(?:export|pub|async|static|public|private|protected|final|abstract|unsafe)\s+)*(?:function|class|def|fn|struct|enum|interface|trait|type|impl|func)\s+([\w$]+)/);
      return m?[{name:m[1],line:index+1}]:[];
    }).slice(0,300);
  },[activeDocument]);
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
      if((event.target as HTMLElement)?.closest(".xterm"))return;
      const modifier = event.ctrlKey || event.metaKey;
      if(modifier&&event.key.toLowerCase()==="p"){event.preventDefault();setPalette(event.shiftKey?"commands":"files");return;}
      if(modifier&&event.shiftKey&&event.key.toLowerCase()==="s"){event.preventDefault();void saveAll();return;}
      if(event.key==="F5"){event.preventDefault();runFile();return;}
      if (modifier && event.key.toLowerCase() === "s") {
        event.preventDefault();
        void saveDocument();
      }
      if (modifier && event.key.toLowerCase() === "j") { event.preventDefault(); setShowTerminal(v => !v); }
      if (modifier && event.key.toLowerCase() === "o") {
        event.preventDefault();
        void openWorkspace();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [openWorkspace, saveDocument, saveAll, activeDocument]);

  const commands:QuickItem[]=[
    {title:"Open folder…",detail:"Ctrl+O",run:()=>void openWorkspace()},
    ...recent.map(path=>({title:"Open recent project",detail:path,run:()=>void openWorkspace(path)})),
    {title:"Save active file",detail:"Ctrl+S",run:()=>void saveDocument()},
    {title:"Save all files",detail:"Ctrl+Shift+S",run:()=>void saveAll()},
    {title:"New file",run:()=>void createFile()},
    {title:"New folder",run:()=>void createFolder()},
    {title:"Project recycle folder",run:()=>void openTrash()},
    {title:"Refresh explorer",run:()=>void refreshWorkspace()},
    {title:"Toggle terminal",detail:"Ctrl+J",run:()=>setShowTerminal(v=>!v)},
    {title:"Open native terminal",run:()=>{setShowTerminal(true);setTerminalMode("terminal");}},
    {title:"Run saved file",detail:"F5",run:runFile},
    {title:"Format document",run:()=>void editorRef.current?.getAction("editor.action.formatDocument")?.run()},
    {title:"Go to line",run:()=>void editorRef.current?.getAction("editor.action.gotoLine")?.run()},
    ...(["git","search","opencode","debug","remote","extensions","settings"] as ToolView[]).map(view=>({title:"Open "+view,run:()=>setTab(view)}))
  ];
  const quickFiles:QuickItem[]=entries.filter(e=>!e.isDir).map(e=>({title:e.name,detail:e.path,run:()=>void openFile(e.path)}));
  return (
    <main className="app-shell">
      {palette&&<QuickPalette key={palette} mode={palette} items={palette==="files"?quickFiles:commands} close={()=>setPalette(null)}/>}
      {trashItems&&<div className="kong-quick-overlay" onMouseDown={e=>{if(e.target===e.currentTarget)setTrashItems(null);}}><section className="kong-quick"><b>Project recycle folder</b><div className="kong-quick-list">{trashItems.map(item=><button key={item.id} onClick={()=>void restoreTrash(item.id)}><span>{item.original}</span><small>Restore</small></button>)}{!trashItems.length&&<p>Recycle folder is empty.</p>}<button onClick={()=>setTrashItems(null)}>Close</button></div></section></div>}
      {treeContext&&<div className="kong-quick-overlay" onMouseDown={e=>{if(e.target===e.currentTarget)setTreeContext(null);}}><section className="kong-quick"><b>{treeContext.path}</b><div className="kong-quick-list"><button onClick={()=>void fileAction(treeContext,"move")}>Rename / move</button><button onClick={()=>void fileAction(treeContext,"trash")}>Move to project recycle folder</button><button onClick={()=>{void navigator.clipboard.writeText(treeContext.path).catch(e=>setError(String(e)));setTreeContext(null);}}>Copy relative path</button><button onClick={()=>setTreeContext(null)}>Cancel</button></div></section></div>}

      <header className="titlebar">
        <div className="brand-lockup">
          <div className="brand-mark"><span>K</span></div>
          <div className="brand-name">KONG <b>IDE</b><small>JUNGLE EDITION</small></div>
        </div>
        <button className="titlebar-center" onClick={()=>void openWorkspace()}>
          <span className={workspacePath ? "status-dot" : "status-dot muted"} />
          {workspacePath ? workspacePath.split(/[\\/]/).filter(Boolean).at(-1) : "No project open"}
          <ChevronDown size={13}/>
        </button>
        <div className="titlebar-actions">
          <button className="icon-button" title="Open project (Ctrl+O)" onClick={()=>void openWorkspace()}><FolderOpen size={16}/></button>
          <button className="icon-button" title="Help" onClick={() => setTab("settings")}><CircleHelp size={16}/></button>
          <button className="icon-button" title="Settings" onClick={() => setTab("settings")}><Settings2 size={16}/></button>
          <div className="avatar">K</div>
        </div>
      </header>

      <div className="kong-menubar">
        <button onClick={()=>setPalette("commands")}>Commands</button><button onClick={()=>setPalette("files")} disabled={!workspacePath}>Quick open</button><button disabled={!workspacePath} onClick={()=>void saveAll()}>Save all</button><button disabled={!activeDocument} onClick={runFile}>Run ▶</button><div className="menu-spacer"/><button onClick={()=>{setShowTerminal(true);setTerminalMode("terminal");}}>Terminal</button><button onClick={()=>setTab("settings")}>Preferences</button>
      </div>
      <div className="workbench">
        <nav className="activity-rail">
          <button className={showExplorer ? "rail-button active" : "rail-button"} title="Explorer" onClick={() => setShowExplorer(!showExplorer)}><Files/></button>
          <button className="rail-button" title="Search in project" onClick={() => setTab("search")}><Search/></button>
          <button className="rail-button" title="Source control" onClick={() => setTab("git")}><GitBranch/></button>
          <button className="rail-button" title="OpenCode" onClick={() => setTab("opencode")}><Bot/></button>
          <button className="rail-button" title="Python debugger" onClick={() => setTab("debug")}><Activity/></button>
          <button className="rail-button" title="Remote Linux" onClick={() => setTab("remote")}><Terminal/></button>
          <button className="rail-button" title="Toggle terminal" onClick={() => setShowTerminal(v=>!v)}><Command/></button>
          <div className="rail-spacer"/>
          <button className="rail-button" title="Extensions" onClick={() => setTab("extensions")}><Layers3/></button>
          <button className="rail-button" title="Keyboard shortcuts" onClick={() => setTab("settings")}><Keyboard/></button>
          <button className="rail-button" title="Settings" onClick={() => setTab("settings")}><Settings2/></button>
        </nav>

        {showExplorer && <aside className="explorer">
          <div className="panel-heading"><span>EXPLORER</span><button className="plain-icon" onClick={() => setShowExplorer(false)}><PanelLeftClose size={15}/></button></div>
          <div className="workspace-label"><ChevronDown size={13}/><span>{workspacePath ? workspacePath.split(/[\\/]/).filter(Boolean).at(-1) : "NO WORKSPACE"}</span></div>
          <div className="explorer-toolbar">
            <button onClick={()=>void openWorkspace()}><FolderOpen size={14}/> Open folder</button>
            <button onClick={createFile} disabled={!workspacePath}><FilePlus2 size={14}/> New file</button>
            <button onClick={()=>void createFolder()} disabled={!workspacePath} title="New folder"><Folder size={14}/>+</button><button onClick={refreshWorkspace} disabled={!workspacePath} title="Refresh"><RefreshCw size={13}/></button>
          </div>
          {workspacePath && <div className="explorer-search"><Search size={13}/><input value={filter} onChange={event => setFilter(event.target.value)} placeholder="Filter files..."/></div>}
          <div className="file-tree">
            {!workspacePath && <div className="empty-tree">Open a folder to see your project files.</div>}
            {visibleEntries.map(entry => (
              <div key={entry.path} className="kong-tree-item"><button
                className={activePath === entry.path ? "tree-row selected" : "tree-row"}
                style={{ paddingLeft: 9 + entry.depth * 13 }}
                onClick={() => entry.isDir ? setCollapsed(prev=>{const next=new Set(prev);if(next.has(entry.path))next.delete(entry.path);else next.add(entry.path);return next;}) : void openFile(entry.path)}
                onContextMenu={event=>{event.preventDefault();setTreeContext(entry);}}
                title={entry.path}
              >
                {entry.isDir ? <>{collapsed.has(entry.path)?<ChevronRight size={10}/>:<ChevronDown size={10}/>}<Folder size={14} className="folder-icon"/></> : <FileCode2 size={14}/>}
                <span>{entry.name}</span>
              </button><button className="tree-actions" title="File actions" onClick={()=>setTreeContext(entry)}>⋯</button></div>
            ))}
          </div>
          {activeDocument&&<div className="kong-outline"><div className="panel-heading"><button onClick={()=>setShowOutline(v=>!v)}>OUTLINE {showOutline?"▾":"▸"}</button></div>{showOutline&&outline.map(o=><button key={o.line} onClick={()=>void openFile(activeDocument.path,o.line)} title={o.name}>{o.name} · {o.line}</button>)}{showOutline&&!outline.length&&<div className="empty-tree">No symbols detected</div>}</div>}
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
            {tab !== "welcome" && tab !== "editor" && <button className="editor-tab active-tab">{tab.toUpperCase()}</button>}
            <div className="tab-spacer"/>
            {activeDocument && <button className="run-button" onClick={() => saveDocument()}><Save size={13}/> Save</button>}
          </div>

          {tab === "welcome" && <div className="welcome-view">
            <div className="welcome-content">
              <div className="hero-kicker"><span/> YOUR DEVELOPMENT JUNGLE</div>
              <div className="hero-title">MAKE IT<br/><em>GORILLA</em><span className="banana">🍌</span></div>
              <p className="hero-copy">A powerful workspace for ambitious builders.<br/>Your ideas. Your tools. Your jungle.</p>
              <div className="welcome-actions">
                <button className="primary-button" onClick={()=>void openWorkspace()}><FolderOpen size={16}/> Open project</button>
                <button className="secondary-button" onClick={() => setTab("opencode")}><Bot size={16}/> Open OpenCode</button>
              </div>
              <div className="feature-grid">
                <div className="feature-card"><Code2/><b>Monaco Editor</b><small>Professional code editing.</small></div>
                <div className="feature-card"><FolderOpen/><b>Real projects</b><small>Browse and edit local files.</small></div>
                <div className="feature-card"><Terminal/><b>Save instantly</b><small>Ctrl / Cmd + S support.</small></div>
              </div>
              <div className="version-line">KONG IDE <span>0.4.0</span><i/> WORKSPACE ENGINE</div>
            </div>
            <div className="hero-decoration"><div className="orbit orbit-one"/><div className="orbit orbit-two"/><div className="banana-art">🍌</div><div className="gorilla-stamp">K<br/><small>JUNGLE<br/>BUILT</small></div></div>
          </div>}

          {tab === "editor" && activeDocument && <div className="editor-view">
            <div className="breadcrumbs"><span>{workspacePath.split(/[\\/]/).filter(Boolean).at(-1) ?? "workspace"}</span><ChevronRight size={12}/><b>{activeDocument.path}</b>{activeDocument.dirty && <span className="dirty-indicator">Unsaved</span>}</div>
            <div className="monaco-wrap">
              <Editor
                height="100%"
                path={workspacePath + "/" + activeDocument.path}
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
                onMount={editor => {
                  editorRef.current = editor;
                  if (targetLine.current !== null) {
                    const line = targetLine.current; targetLine.current = null;
                    editor.revealLineInCenter(line); editor.setPosition({lineNumber:line,column:1});
                  }
                }}
                onValidate={markers=>setProblems(markers)}
                value={activeDocument.content}
                onChange={updateActiveDocument}
                options={{
                  automaticLayout: true,
                  minimap: { enabled: minimap },
                  fontSize,
                  fontFamily: "'DM Mono', 'Cascadia Code', monospace",
                  fontLigatures: true,
                  tabSize: 2,
                  scrollBeyondLastLine: false,
                  smoothScrolling: true,
                  cursorBlinking: "smooth",
                  padding: { top: 14, bottom: 14 },
                  renderLineHighlight: "all",
                  wordWrap: wrap ? "on" : "off"
                }}
              />
            </div>
          </div>}

          {tab === "editor" && !activeDocument && <div className="empty-editor"><Code2 size={28}/><b>Choose a file from Explorer</b><span>Open a project and select a source file to start editing.</span><button className="secondary-button" onClick={()=>void openWorkspace()}><FolderOpen size={14}/> Open project</button></div>}

          <div className="kong-tool-host" hidden={tab === "welcome" || tab === "editor"}>
            <ToolPanel view={tab === "welcome" || tab === "editor" ? "settings" : tab} workspace={workspacePath} activePath={activePath} launch={launch} openFile={(path,line)=>void openFile(path,line)} dirty={documents.some(d=>d.dirty)} changed={()=>{setDocuments([]);setActivePath("");setProblems([]);void refreshWorkspace();}} fontSize={fontSize} setFontSize={setFontSize} minimap={minimap} setMinimap={setMinimap} wrap={wrap} setWrap={setWrap}/>
          </div>

          <section className="terminal-panel kong-terminal-expanded" hidden={!showTerminal}>
            <div className="terminal-heading"><div>{(["output","problems","terminal","processes"] as const).map(mode=><button key={mode} className={terminalMode===mode?"terminal-tab active":"terminal-tab"} onClick={()=>setTerminalMode(mode)}>{mode.toUpperCase()}</button>)}</div><button className="icon-button" title="Hide terminal" onClick={() => setShowTerminal(false)}><X size={15}/></button></div>
            {terminalMode==="output" && <div className="terminal-body">{error ? <div className="output-error"><AlertCircle size={14}/>{error}</div> : <div className="output-success"><CheckCircle2 size={14}/>{notice}</div>}</div>}
            {terminalMode==="problems" && <div className="terminal-body">{problems.length?problems.map((p,i)=><div key={i}>{p.startLineNumber}:{p.startColumn} · {p.message}</div>):"No Monaco diagnostics for the current file."}</div>}
            <PtyConsole workspace={workspacePath} visible={showTerminal&&terminalMode==="terminal"}/><ProcessConsole workspace={workspacePath} request={processRequest} visible={terminalMode==="processes"}/>
          </section>
          <footer className="statusbar"><span><GitBranch size={12}/> Local</span><span>{problems.length + (error ? 1 : 0)} issues <i/> {documents.filter(doc => doc.dirty).length} unsaved</span><span className="status-right">{activeDocument ? languageFor(activeDocument.path).toUpperCase() : "KONG JUNGLE"} <b>●</b> UTF-8</span></footer>
        </section>
      </div>
      {error&&terminalMode!=="output"&&<div className="kong-status-error" role="alert"><span>{error}</span><button onClick={()=>setError("")}>Dismiss</button></div>}
      {busy && <div className="busy-overlay"><div className="busy-card"><div className="spinner"/><b>Opening your jungle...</b></div></div>}
    </main>
  );
}


