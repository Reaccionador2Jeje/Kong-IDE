import { useEffect, useRef, useState } from "react";
import { Terminal } from "@xterm/xterm";
import { FitAddon } from "@xterm/addon-fit";
import { invoke } from "@tauri-apps/api/core";
import "@xterm/xterm/css/xterm.css";
import "./workbench.css";

type ReadResult = { data: number[]; cursor: number; truncated: boolean; eof: boolean };
function TerminalPane({id, visible, onExit}: {id:string; visible:boolean;onExit:()=>void}) {
  const container = useRef<HTMLDivElement>(null);
  const fitRef = useRef<FitAddon|null>(null);
  const terminal = useRef<Terminal|null>(null);
  const ended = useRef(false);
  const [error,setError]=useState("");
  const exitRef=useRef(onExit); exitRef.current=onExit;
  useEffect(()=>{
    const node=container.current;if(!node)return;
    let disposed=false, busy=false, cursor=0, timer:number|undefined;
    ended.current=false;
    const term=new Terminal({cursorBlink:true,fontFamily:"monospace",fontSize:13,scrollback:6000,allowProposedApi:false,theme:{background:"#11120e",foreground:"#ecebdc",cursor:"#f5ca45",selectionBackground:"#79682c"}});
    const fit=new FitAddon(); term.loadAddon(fit);term.open(node);terminal.current=term;fitRef.current=fit;
    const report=(e:unknown)=>{if(!disposed)setError(String(e));};
    let queue=Promise.resolve();
    const input=term.onData(data=>{
      if(ended.current)return;
      queue=queue.then(async()=>{if(disposed)return;for(let i=0;i<data.length;i+=8192)await invoke("pty_write",{id,input:data.slice(i,i+8192)});}).catch(report);
    });
    const resize=term.onResize(({rows,cols})=>{if(!ended.current)void invoke("pty_resize",{id,rows,cols}).catch(report);});
    term.attachCustomKeyEventHandler(e=>{
      if(e.type==="keydown"&&e.ctrlKey&&e.shiftKey&&e.key.toLowerCase()==="c"){if(term.hasSelection())void navigator.clipboard.writeText(term.getSelection()).catch(report);return false;}
      if(e.type==="keydown"&&e.ctrlKey&&e.shiftKey&&e.key.toLowerCase()==="v"){void navigator.clipboard.readText().then(text=>term.paste(text)).catch(report);return false;}
      return true;
    });
    const fitNow=()=>{if(node.clientWidth>0&&node.clientHeight>0&&!disposed){try{fit.fit();}catch(e){report(e);}}};
    const observer=new ResizeObserver(fitNow);observer.observe(node);fitNow();
    timer=window.setInterval(async()=>{
      if(busy||disposed||ended.current)return;busy=true;
      try {
        const result=await invoke<ReadResult>("pty_read",{id,cursor});
        if(disposed)return;
        if(result.truncated)term.writeln("\r\n[Earlier terminal output discarded]\r\n");
        if(result.data.length)term.write(new Uint8Array(result.data));
        cursor=result.cursor;
        if(result.eof){ended.current=true;term.writeln("\r\n[Shell exited]");exitRef.current();}
      }catch(e){report(e);ended.current=true;exitRef.current();}finally{busy=false;}
    },80);
    return()=>{disposed=true;window.clearInterval(timer);observer.disconnect();input.dispose();resize.dispose();term.dispose();terminal.current=null;fitRef.current=null;};
  },[id]);
  useEffect(()=>{if(visible){const frame=requestAnimationFrame(()=>{try{fitRef.current?.fit();terminal.current?.focus();}catch{/* next resize will retry */}});return()=>cancelAnimationFrame(frame);}},[visible]);
  return <div className="pty-pane" hidden={!visible}>{error&&<div className="kong-error">{error}</div>}<div ref={container} className="pty-container"/></div>;
}
type Session={id:string; title:string; exited:boolean};
export function PtyConsole({workspace,visible}:{workspace:string;visible:boolean}) {
  const [sessions,setSessions]=useState<Session[]>([]);const [active,setActive]=useState("");const [error,setError]=useState("");const [busy,setBusy]=useState(false);
  const ids=useRef(new Set<string>());const gen=useRef(0);const serial=useRef(0);
  useEffect(()=>{gen.current++;setSessions([]);setActive("");setBusy(false);setError("");return()=>{gen.current++;for(const id of ids.current)void invoke("pty_close",{id}).catch(()=>{});ids.current.clear();};},[workspace]);
  async function start(){
    if(!workspace)return;const id=crypto.randomUUID();const generation=gen.current;setBusy(true);setError("");
    try{await invoke("pty_start",{id,rows:24,cols:80});if(generation!==gen.current){await invoke("pty_close",{id});return;}ids.current.add(id);setSessions(v=>[...v,{id,title:"Terminal "+(++serial.current),exited:false}]);setActive(id);}
    catch(e){if(generation===gen.current)setError(String(e));}finally{if(generation===gen.current)setBusy(false);}
  }
  async function close(id:string){try{await invoke("pty_close",{id});ids.current.delete(id);const next=sessions.filter(s=>s.id!==id);setSessions(next);if(active===id)setActive(next.at(-1)?.id??"");}catch(e){setError(String(e));}}
  return <div className="pty-console" hidden={!visible}>
    <div className="kong-tools-row"><button disabled={!workspace||busy} onClick={()=>void start()}>+ Terminal</button>{sessions.map(s=><button className={active===s.id?"selected":""} key={s.id} onClick={()=>setActive(s.id)}>{s.title}{s.exited?" (exited)":""}</button>)}{active&&<button onClick={()=>void close(active)}>Close</button>}</div>
    {error&&<div className="kong-error">{error}</div>}
    {!sessions.length&&<p className="pty-empty">{workspace?"Create a terminal to use your native shell.":"Open a project first."}</p>}
    {sessions.map(s=><TerminalPane key={s.id} id={s.id} visible={visible&&active===s.id} onExit={()=>setSessions(v=>v.map(t=>t.id===s.id?{...t,exited:true}:t))}/>)}
  </div>;
}
