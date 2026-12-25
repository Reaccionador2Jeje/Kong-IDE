import { useEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import "./tools.css";

type Snapshot = { output: string; running: boolean; exitCode: number | null };
type Kind = "shell" | "opencode" | "python-debug" | "task";
type Hit = { path: string; line: number; text: string };
export type ToolView = "git" | "search" | "opencode" | "debug" | "extensions" | "remote" | "settings";
export type ProcessRequest = { kind: Kind; args: string[]; label: string };
type Session = ProcessRequest & { id: string; snapshot: Snapshot };
const errorText = (e: unknown) => String(e);
const uid = () => crypto.randomUUID();

export function ProcessConsole({ workspace, request, visible }: { workspace: string; request: (ProcessRequest & { nonce: string }) | null; visible: boolean }) {
  const [sessions, setSessions] = useState<Session[]>([]);
  const [active, setActive] = useState("");
  const [line, setLine] = useState("");
  const [error, setError] = useState("");
  const [starting, setStarting] = useState(false);
  const ids = useRef(new Set<string>());
  const generation = useRef(0);
  const handled = useRef("");
  const outputRef = useRef<HTMLPreElement>(null);
  useEffect(() => {
    generation.current++;
    setSessions([]); setActive(""); setError(""); setStarting(false);
    return () => { generation.current++; for (const id of ids.current) void invoke("close_process", { id }).catch(() => {}); ids.current.clear(); };
  }, [workspace]);
  async function start(spec: ProcessRequest) {
    if (!workspace) { setError("Open a local workspace first."); return; }
    const id = uid(); const gen = generation.current;
    setStarting(true); setError("");
    try {
      await invoke("start_process", { id, kind: spec.kind, args: spec.args });
      if (gen !== generation.current) { await invoke("close_process", { id }); return; }
      ids.current.add(id);
      setSessions(current => [...current, { ...spec, id, snapshot: { output: "", running: true, exitCode: null } }]);
      setActive(id);
    } catch (e) { if (gen === generation.current) setError(errorText(e)); }
    finally { if (gen === generation.current) setStarting(false); }
  }
  useEffect(() => {
    if (!request || request.nonce === handled.current) return;
    handled.current = request.nonce;
    void start(request);
    // Requests are unique and consumed once; the workspace is captured when launched.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [request]);
  useEffect(() => {
    let disposed = false;
    let busy = false;
    const timer = window.setInterval(async () => {
      if (busy) return;
      busy = true;
      const results = await Promise.all([...ids.current].map(async id => {
        try { return { id, snapshot: await invoke<Snapshot>("poll_process", { id }) }; }
        catch { return null; }
      }));
      if (!disposed) setSessions(current => current.map(s => {
        const result = results.find(r => r?.id === s.id);
        return result ? { ...s, snapshot: result.snapshot } : s;
      }));
      busy = false;
    }, 350);
    return () => { disposed = true; window.clearInterval(timer); };
  }, [workspace]);
  const selected = sessions.find(s => s.id === active);
  const output = selected?.snapshot.output;
  useEffect(() => { if (outputRef.current) outputRef.current.scrollTop = outputRef.current.scrollHeight; }, [output, active]);
  async function send(input: string) {
    if (!selected || !selected.snapshot.running || !input.trim()) return;
    try { await invoke("send_process", { id: selected.id, input }); setLine(""); }
    catch (e) { setError(errorText(e)); }
  }
  async function close(id: string) {
    try { await invoke("close_process", { id }); ids.current.delete(id);
      const remaining = sessions.filter(s => s.id !== id); setSessions(remaining);
      if (active === id) setActive(remaining.at(-1)?.id ?? "");
    } catch (e) { setError(errorText(e)); }
  }
  return <div className="kong-console" hidden={!visible}>
    <div className="kong-tools-row"><button disabled={!workspace || starting} onClick={() => void start({ kind: "shell", args: [], label: "Shell" })}>+ Shell</button>
      {sessions.map(s => <button className={s.id === active ? "selected" : ""} key={s.id} onClick={() => setActive(s.id)}>{s.label} {s.snapshot.running ? "●" : "■"}</button>)}
      {selected && <button onClick={() => void close(selected.id)}>Close / stop</button>}
    </div>
    {error && <p className="kong-error">{error}</p>}
    <pre ref={outputRef} className="kong-console-output">{output || (selected ? "Waiting for output…" : "Create a shell or launch a tool.")}</pre>
    {selected && !selected.snapshot.running && <small>Process ended · exit {selected.snapshot.exitCode ?? "unknown"}</small>}
    {selected?.kind === "python-debug" && selected.snapshot.running && <div className="kong-tools-row">{[["Continue","c"],["Step","s"],["Next","n"],["Return","r"],["Stack","w"],["Locals","pp locals()"],["Quit","q"]].map(([label, cmd]) => <button key={cmd} onClick={() => void send(cmd)}>{label}</button>)}</div>}
    <form className="kong-tools-row" onSubmit={e => { e.preventDefault(); void send(line); }}>
      <input value={line} onChange={e => setLine(e.target.value)} disabled={!selected?.snapshot.running} placeholder={selected?.kind === "python-debug" ? "pdb command (b 12, p variable…)" : "Enter command or process input"} aria-label="Process input"/>
      <button disabled={!selected?.snapshot.running || !line.trim()}>Send</button>
    </form>
  </div>;
}

function GitPanel({ workspace, activePath, changed, dirty }: { workspace: string; activePath: string; changed: () => void; dirty: boolean }) {
  const [value, setValue] = useState("");
  const [output, setOutput] = useState("");
  const [busy, setBusy] = useState(false);
  async function run(action: string, arg = "") {
    if (dirty && ["checkout","new-branch","pull"].includes(action)) { setOutput("Save or close unsaved editor files first."); return; }
    if (["checkout","new-branch","pull","push","commit","init"].includes(action) && !window.confirm("Run git " + action + " in the opened project?")) return;
    setBusy(true);
    try {
      const result = await invoke<{ output: string; ok: boolean }>("git_action", { action, value: arg });
      setOutput((result.ok ? "" : "Git error\n") + (result.output || "Done."));
      if (result.ok && ["checkout","new-branch","pull","init"].includes(action)) changed();
    } catch (e) { setOutput(errorText(e)); }
    finally { setBusy(false); }
  }
  return <><h2>Source control</h2><p>Uses the installed Git executable and your existing credentials.</p>
    <div className="kong-tools-row">{["status","diff","staged","log","branches","init","pull","push"].map(a => <button key={a} disabled={!workspace || busy} onClick={() => void run(a)}>{a}</button>)}</div>
    <div className="kong-tools-row"><input value={value} onChange={e => setValue(e.target.value)} placeholder="Commit message, branch or file path"/><button disabled={!workspace || busy || !value.trim()} onClick={() => void run("commit", value)}>Commit staged</button><button disabled={!workspace || busy || !value.trim()} onClick={() => void run("checkout", value)}>Switch branch</button><button disabled={!workspace || busy || !value.trim()} onClick={() => void run("new-branch", value)}>New branch</button></div>
    <div className="kong-tools-row"><button disabled={!workspace || busy || !(activePath || value)} onClick={() => void run("stage", value || activePath)}>Stage file</button><button disabled={!workspace || busy || !(activePath || value)} onClick={() => void run("unstage", value || activePath)}>Unstage file</button><span>{value || activePath || "No file selected"}</span></div>
    <pre className="kong-tool-output">{output || "Select Status to inspect the repository."}</pre></>;
}
function SearchPanel({ workspace, openFile }: { workspace: string; openFile: (file: string, line?: number) => void }) {
  const [query, setQuery] = useState(""); const [hits, setHits] = useState<Hit[]>([]); const [message, setMessage] = useState(""); const [busy, setBusy] = useState(false);
  async function search() { setBusy(true); try { const result = await invoke<Hit[]>("search_workspace", {query}); setHits(result); setMessage(result.length + " matches (up to 500)"); } catch(e) {setMessage(errorText(e));} finally {setBusy(false);} }
  return <><h2>Search project</h2><form className="kong-tools-row" onSubmit={e => {e.preventDefault(); void search();}}><input value={query} onChange={e=>setQuery(e.target.value)} placeholder="Find text across source files"/><button disabled={!workspace || busy || !query.trim()}>Search</button></form><p>{message}</p><div className="kong-results">{hits.map((h,i)=><button key={i} onClick={()=>openFile(h.path,h.line)}><b>{h.path}:{h.line}</b><code>{h.text}</code></button>)}</div></>;
}

type Task = { name: string; program: string; args: string[] };
function Extensions({ workspace, launch }: { workspace: string; launch: (r: ProcessRequest)=>void }) {
  const [text, setText] = useState(""); const [tasks, setTasks] = useState<Task[]>([]); const [message, setMessage] = useState("");
  async function load() { try { const data = await invoke<string>("read_workspace_file", {path: ".kong/tasks.json"}); setText(data); install(data); } catch(e) {setMessage(errorText(e));} }
  function install(data: string) {
    try {
      const parsed: unknown = JSON.parse(data);
      if (!Array.isArray(parsed) || parsed.length > 50 || !parsed.every(t => t && typeof t.name === "string" && t.name.trim() && typeof t.program === "string" && t.program.trim() && Array.isArray(t.args) && t.args.every((a: unknown)=>typeof a==="string"))) throw new Error("Expected up to 50 {name, program, args[]} tasks.");
      setTasks(parsed as Task[]); setMessage("Loaded " + parsed.length + " tasks. Nothing runs automatically.");
    } catch(e) {setMessage(errorText(e));}
  }
  return <><h2>Task extensions</h2><p>Load declarative project tasks from .kong/tasks.json or paste a task manifest. Review each command before running it.</p>
    <div className="kong-tools-row"><button disabled={!workspace} onClick={()=>void load()}>Load workspace manifest</button><button onClick={()=>setText(JSON.stringify([{name:"Test",program:"npm",args:["test"]}],null,2))}>Example manifest</button><button onClick={()=>install(text)}>Load JSON</button><button onClick={()=>{setTasks([]);setMessage("Tasks disabled.");}}>Disable all</button></div>
    <textarea rows={7} value={text} onChange={e=>setText(e.target.value)} placeholder="Task manifest JSON"/><p>{message}</p>
    {tasks.map((t,i)=><div className="kong-task" key={i}><b>{t.name}</b><code>{JSON.stringify([t.program,...t.args])}</code><button disabled={!workspace} onClick={()=>{if(window.confirm("Run this local command?\n"+JSON.stringify([t.program,...t.args])))launch({kind:"task",args:[t.program,...t.args],label:t.name});}}>Run</button></div>)}</>;
}

function RemotePanel() {
  const [endpoint,setEndpoint]=useState(""); const [token,setToken]=useState(""); const [id,setId]=useState(""); const [sessionId,setSessionId]=useState(""); const [command,setCommand]=useState(""); const [output,setOutput]=useState(""); const [busy,setBusy]=useState(false);
  const requestId=useRef("");
  useEffect(()=>{let cancelled=false;let unlisten:(()=>void)|undefined; void listen<{requestId:string;chunk:string}>("kong-remote-output",e=>{if(e.payload.requestId===requestId.current)setOutput(v=>(v+e.payload.chunk).slice(-262144));}).then(fn=>{if(cancelled)fn();else unlisten=fn;}).catch(e=>setOutput(errorText(e)));return()=>{cancelled=true;unlisten?.();};},[]);
  async function run(action:string) {
    if(action==="delete"&&!window.confirm("Terminate remote sandbox?"))return;
    setBusy(true);setOutput("");requestId.current=uid();
    try {
      const data=await invoke<string>("remote_request",{endpoint,token,action,id,sessionId,command,requestId:requestId.current});
      if(action!=="exec")setOutput(data);
      if(action==="create"){const result=JSON.parse(data) as {id?:string;sessionId?:string};if(!result.id||!result.sessionId)throw new Error("Provider did not return session identifiers.");setId(result.id);setSessionId(result.sessionId);}
      if(action==="delete"){setId("");setSessionId("");}
    } catch(e){setOutput(v=>v+"\n"+errorText(e));}finally{setBusy(false);}
  }
  return <><h2>Remote Linux</h2><p>Private OpenSandbox Worker connection. Credentials stay in memory. Sandbox expires according to the server policy; delete it when finished.</p>
    <label>Worker HTTPS URL<input value={endpoint} disabled={busy||!!id} onChange={e=>setEndpoint(e.target.value)} placeholder="https://kong-ide-backend.example.workers.dev"/></label>
    <label>Private API token<input type="password" value={token} disabled={busy||!!id} onChange={e=>setToken(e.target.value)} autoComplete="off"/></label>
    <div className="kong-tools-row"><button disabled={busy||!endpoint} onClick={()=>void run("health")}>Health</button><button disabled={busy||!!id||!endpoint||!token} onClick={()=>void run("create")}>Create sandbox</button><button disabled={busy||!id} onClick={()=>void run("status")}>Status</button><button disabled={busy||!id} onClick={()=>void run("delete")}>Delete</button></div>
    <label>Sandbox ID<input value={id} readOnly/></label>
    <form className="kong-tools-row" onSubmit={e=>{e.preventDefault();void run("exec");}}><input value={command} onChange={e=>setCommand(e.target.value)} placeholder="Remote shell command"/><button disabled={busy||!id||!command.trim()}>Execute</button></form><pre className="kong-tool-output">{output}</pre></>;
}

export function ToolPanel({ view, workspace, activePath, launch, openFile, changed, fontSize, setFontSize, minimap, setMinimap, wrap, setWrap, dirty }: {
  view:ToolView; workspace:string; activePath:string; launch:(r:ProcessRequest)=>void; openFile:(path:string,line?:number)=>void; changed:()=>void;
  dirty:boolean; fontSize:number; setFontSize:(n:number)=>void; minimap:boolean; setMinimap:(v:boolean)=>void; wrap:boolean; setWrap:(v:boolean)=>void;
}) {
  const [prompt,setPrompt]=useState(""); const [model,setModel]=useState(""); const [continueSession,setContinue]=useState(false); const [debugPath,setDebugPath]=useState(""); const [breakpoint,setBreakpoint]=useState("");
  return <section className="kong-tool-panel">
    {view==="git" && <GitPanel key={workspace} workspace={workspace} activePath={activePath} changed={changed} dirty={dirty}/>}
    {view==="search" && <SearchPanel key={workspace} workspace={workspace} openFile={openFile}/>}
    {view==="opencode" && <><h2>OpenCode</h2><p>Uses your installed OpenCode CLI and its existing provider configuration. The agent can access local files and run tools. Only use it in trusted projects.</p>
      <label>Model (optional, provider/model)<input value={model} onChange={e=>setModel(e.target.value)}/></label>
      <label><input type="checkbox" checked={continueSession} onChange={e=>setContinue(e.target.checked)}/> Continue last session</label>
      <textarea rows={5} value={prompt} onChange={e=>setPrompt(e.target.value)} placeholder="Describe your coding task"/>
      <button disabled={!workspace||!prompt.trim()} onClick={()=>{if(window.confirm("Allow OpenCode to run this task in the workspace? Its configured permissions apply."))launch({kind:"opencode",args:[...(continueSession?["--continue"]:[]),...(model.trim()?["--model",model.trim()]:[]),"--",prompt],label:"OpenCode"});}}>Run agent</button>
      <p>Configure providers with the OpenCode CLI (for example, opencode auth login). Output appears in the terminal.</p></>}
    {view==="debug" && <><h2>Python debugger</h2><p>Native Python pdb session. Start a saved Python file, then use terminal step, continue, stack, locals and breakpoint commands.</p>
      <label>Script path<input value={debugPath} onChange={e=>setDebugPath(e.target.value)} placeholder={activePath||"main.py"}/></label><button disabled={!workspace||!(debugPath||activePath).endsWith(".py")} onClick={()=>launch({kind:"python-debug",args:[debugPath||activePath],label:"Python debugger"})}>Start debugger</button>
      <label>Breakpoint example<input value={breakpoint} onChange={e=>setBreakpoint(e.target.value)} placeholder="12"/></label><p>In the debugger terminal enter <code>b {breakpoint||"12"}</code> then <code>c</code>.</p></>}
    {view==="extensions" && <Extensions key={workspace} workspace={workspace} launch={launch}/>}
    <div hidden={view!=="remote"}><RemotePanel/></div>
    {view==="settings" && <><h2>Editor settings</h2><label>Font size<input type="number" min={10} max={30} value={fontSize} onChange={e=>setFontSize(Math.max(10,Math.min(30,Number(e.target.value)||13)))}/></label>
      <label><input type="checkbox" checked={minimap} onChange={e=>setMinimap(e.target.checked)}/> Minimap</label><label><input type="checkbox" checked={wrap} onChange={e=>setWrap(e.target.checked)}/> Word wrap</label><h3>Keyboard</h3><p>Ctrl/Cmd+O · Open workspace<br/>Ctrl/Cmd+S · Save current file<br/>Ctrl/Cmd+J · Toggle terminal</p></>}
  </section>;
}
