import { useState } from "react";
import {
  Activity, Bot, ChevronDown, ChevronRight, CircleHelp, Code2,
  Command, FileCode2, Files, Folder, GitBranch, Keyboard,
  Layers3, PanelLeftClose, Play, Search, Settings2, Terminal,
  X
} from "lucide-react";

type WorkspaceTab = "welcome" | "editor" | "opencode";

const starterCode = `// Welcome to Kong IDE 🍌
function buildSomethingAmazing() {
  const idea = "Your next big project";
  console.log("🦍 Kong mode activated:", idea);
  return idea;
}

buildSomethingAmazing();
`;

export default function App() {
  const [tab, setTab] = useState<WorkspaceTab>("welcome");
  const [showExplorer, setShowExplorer] = useState(true);
  const [showTerminal, setShowTerminal] = useState(true);
  const [code, setCode] = useState(starterCode);
  const [activeFile, setActiveFile] = useState("welcome.ts");
  const [terminalInput, setTerminalInput] = useState("");

  return (
    <main className="app-shell">
      <header className="titlebar">
        <div className="brand-lockup">
          <div className="brand-mark"><span> K </span></div>
          <div className="brand-name">KONG <b>IDE</b><small>JUNGLE EDITION</small></div>
        </div>
        <div className="titlebar-center"><span className="status-dot" /> Workspace <ChevronDown size={13} /></div>
        <div className="titlebar-actions">
          <button className="icon-button" title="Help"><CircleHelp size={16}/></button>
          <button className="icon-button" title="Settings"><Settings2 size={16}/></button>
          <div className="avatar">K</div>
        </div>
      </header>

      <div className="workbench">
        <nav className="activity-rail">
          <button className={showExplorer ? "rail-button active" : "rail-button"} title="Explorer" onClick={() => setShowExplorer(!showExplorer)}><Files/></button>
          <button className="rail-button" title="Search"><Search/></button>
          <button className="rail-button" title="Source control"><GitBranch/></button>
          <button className="rail-button" title="OpenCode" onClick={() => setTab("opencode")}><Bot/></button>
          <div className="rail-spacer"/>
          <button className="rail-button" title="Extensions"><Layers3/></button>
          <button className="rail-button" title="Keyboard shortcuts"><Keyboard/></button>
          <button className="rail-button" title="Settings"><Settings2/></button>
        </nav>

        {showExplorer && <aside className="explorer">
          <div className="panel-heading"><span>EXPLORER</span><PanelLeftClose size={15} onClick={() => setShowExplorer(false)}/></div>
          <div className="workspace-label"><ChevronDown size={13}/> KONG WORKSPACE</div>
          <div className="file-tree">
            <button className="tree-row"><ChevronRight size={13}/><Folder size={15} className="folder-icon"/> src</button>
            <button className="tree-row selected" onClick={() => {setTab("editor"); setActiveFile("welcome.ts");}}><FileCode2 size={15}/> welcome.ts</button>
            <button className="tree-row"><ChevronRight size={13}/><Folder size={15} className="folder-icon"/> public</button>
            <button className="tree-row"><FileCode2 size={15}/> package.json</button>
            <button className="tree-row"><FileCode2 size={15}/> README.md</button>
          </div>
          <div className="explorer-bottom"><div className="panel-heading">JUNGLE TOOLS</div><div className="tool-card"><Activity size={15}/><span><b>Workspace health</b><small>Ready for your next build</small></span></div></div>
        </aside>}

        <section className="main-area">
          <div className="tab-strip">
            <button className={tab === "welcome" ? "editor-tab active-tab" : "editor-tab"} onClick={() => setTab("welcome")}><Command size={13}/> Welcome</button>
            {tab === "editor" && <button className="editor-tab active-tab"><FileCode2 size={13}/>{activeFile}<X size={13}/></button>}
            {tab === "opencode" && <button className="editor-tab active-tab"><Bot size={13}/>OpenCode</button>}
            <div className="tab-spacer"/>
            <button className="run-button" onClick={() => setShowTerminal(true)}><Play size={13} fill="currentColor"/> Run</button>
          </div>

          {tab === "welcome" && <div className="welcome-view">
            <div className="welcome-content">
              <div className="hero-kicker"><span/> YOUR DEVELOPMENT JUNGLE</div>
              <div className="hero-title">MAKE IT<br/><em>GORILLA</em><span className="banana">🍌</span></div>
              <p className="hero-copy">A powerful workspace for ambitious builders.<br/>Your ideas. Your tools. Your jungle.</p>
              <div className="welcome-actions">
                <button className="primary-button" onClick={() => setTab("editor")}><Code2 size={16}/> Open editor</button>
                <button className="secondary-button" onClick={() => setTab("opencode")}><Bot size={16}/> Open OpenCode</button>
              </div>
              <div className="feature-grid">
                <div className="feature-card"><Code2/><b>Code freely</b><small>A focused coding workspace.</small></div>
                <div className="feature-card"><Bot/><b>AI companion</b><small>OpenCode integration is next.</small></div>
                <div className="feature-card"><Terminal/><b>Built-in terminal</b><small>Work without leaving the IDE.</small></div>
              </div>
              <div className="version-line">KONG IDE <span>0.1.0</span><i/> EARLY DEVELOPMENT BUILD</div>
            </div>
            <div className="hero-decoration"><div className="orbit orbit-one"/><div className="orbit orbit-two"/><div className="banana-art">🍌</div><div className="gorilla-stamp">K<br/><small>JUNGLE<br/>BUILT</small></div></div>
          </div>}

          {tab === "editor" && <div className="editor-view">
            <div className="breadcrumbs"><span>src</span><ChevronRight size={12}/><b>{activeFile}</b></div>
            <div className="code-area"><div className="line-numbers">{code.split("\n").map((_, i) => <span key={i}>{i + 1}</span>)}</div><textarea aria-label="Code editor" spellCheck={false} value={code} onChange={e => setCode(e.target.value)}/></div>
          </div>}

          {tab === "opencode" && <div className="opencode-view">
            <div className="opencode-icon"><Bot size={28}/></div>
            <div className="hero-kicker">KONG AI WORKSPACE</div>
            <h1>OpenCode <span>integration</span></h1>
            <p>The dedicated OpenCode agent experience belongs here. This panel is the integration entry point; the runtime bridge, session management and permission controls are being implemented.</p>
            <div className="integration-status"><span className="status-dot muted"/> Integration scaffold · not connected yet</div>
            <button className="secondary-button" onClick={() => setTab("welcome")}>Back to workspace</button>
          </div>}

          {showTerminal && <section className="terminal-panel">
            <div className="terminal-heading"><div><button className="terminal-tab active">TERMINAL</button><button className="terminal-tab">OUTPUT</button><button className="terminal-tab">PROBLEMS</button></div><button className="icon-button" onClick={() => setShowTerminal(false)}><X size={15}/></button></div>
            <div className="terminal-body"><div className="terminal-line"><span className="prompt">kong@jungle</span><span className="path"> ~/workspace</span><span className="prompt-symbol"> $ </span><span>Welcome to Kong IDE. Terminal backend will be connected in the next implementation stage.</span></div><div className="terminal-input-row"><span className="prompt">kong@jungle</span><span className="prompt-symbol"> $ </span><input value={terminalInput} onChange={e => setTerminalInput(e.target.value)} placeholder="Terminal integration pending..." onKeyDown={e => {if(e.key === "Enter") setTerminalInput("");}}/></div></div>
          </section>}
          <footer className="statusbar"><span><GitBranch size={12}/> main</span><span>0 errors <i/> 0 warnings</span><span className="status-right">KONG JUNGLE <b>●</b> UTF-8&nbsp;&nbsp; TypeScript</span></footer>
        </section>
      </div>
    </main>
  );
}
