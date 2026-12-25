import { useEffect,useMemo,useRef,useState } from "react";
export type QuickItem = {title:string;detail?:string;run:()=>void};
export function QuickPalette({mode,items,close}:{mode:"files"|"commands";items:QuickItem[];close:()=>void}){
  const [query,setQuery]=useState("");const [selected,setSelected]=useState(0);const input=useRef<HTMLInputElement>(null);const list=useRef<HTMLDivElement>(null);
  const matches=useMemo(()=>{const words=query.toLowerCase().split(/\s+/).filter(Boolean);return items.filter(i=>words.every(w=>(i.title+" "+(i.detail??"")).toLowerCase().includes(w))).slice(0,200);},[query,items]);
  useEffect(()=>{input.current?.focus();},[]);
  useEffect(()=>{list.current?.querySelector(".picked")?.scrollIntoView({block:"nearest"});},[selected]);
  function run(item:QuickItem){close();item.run();}
  return <div className="kong-quick-overlay" onMouseDown={e=>{if(e.target===e.currentTarget)close();}}><section className="kong-quick" role="dialog" aria-modal="true" aria-label={mode==="files"?"Quick open":"Command palette"} onKeyDown={e=>{
    if(e.key==="Escape"){e.preventDefault();close();}
    if(e.key==="ArrowDown"){e.preventDefault();setSelected(i=>Math.min(i+1,Math.max(0,matches.length-1)));}
    if(e.key==="ArrowUp"){e.preventDefault();setSelected(i=>Math.max(0,i-1));}
    if(e.key==="Enter"){e.preventDefault();if(matches[selected])run(matches[selected]);}
  }}><input ref={input} placeholder={mode==="files"?"Search workspace files…":"Type a command…"} value={query} onChange={e=>{setQuery(e.target.value);setSelected(0);}}/>
    <div ref={list} className="kong-quick-list">{matches.map((i,n)=><button key={i.title+"-"+n} className={n===selected?"picked":""} onClick={()=>run(i)}><span>{i.title}</span><small>{i.detail}</small></button>)}{!matches.length&&<p>No matching items</p>}</div><footer>↑ ↓ Navigate · Enter Open · Esc Close</footer></section></div>;
}
