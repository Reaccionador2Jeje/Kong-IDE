import { useEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { FitAddon } from "@xterm/addon-fit";
import { Terminal as XTerm } from "@xterm/xterm";
import { Play, RefreshCw, X } from "lucide-react";
import "@xterm/xterm/css/xterm.css";

type TerminalProfile = {
  id: string;
  label: string;
  available: boolean;
  isDefault: boolean;
};

type TerminalPanelProps = {
  cwd: string;
  onClose: () => void;
};

export default function TerminalPanel({ cwd, onClose }: TerminalPanelProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const terminalRef = useRef<XTerm | null>(null);
  const fitRef = useRef<FitAddon | null>(null);
  const terminalIdRef = useRef<number | null>(null);
  const [profiles, setProfiles] = useState<TerminalProfile[]>([]);
  const [selectedProfile, setSelectedProfile] = useState("");
  const [terminalReady, setTerminalReady] = useState(false);
  const [restartNonce, setRestartNonce] = useState(0);
  const [status, setStatus] = useState("Detecting local shells…");
  const [running, setRunning] = useState(false);

  useEffect(() => {
    const terminal = new XTerm({
      cursorBlink: true,
      cursorStyle: "bar",
      convertEol: true,
      scrollback: 5000,
      fontSize: 12,
      fontFamily: "'DM Mono', 'Cascadia Code', 'SFMono-Regular', monospace",
      theme: {
        background: "#12130f",
        foreground: "#e8e6d8",
        cursor: "#f4c943",
        selectionBackground: "#71602788",
        black: "#171812",
        red: "#e18b70",
        green: "#b9cb83",
        yellow: "#f4c943",
        blue: "#8eabd0",
        magenta: "#c6a4d9",
        cyan: "#8bc4bd",
        white: "#e8e6d8",
        brightBlack: "#777866",
        brightRed: "#ef9b82",
        brightGreen: "#c9dc91",
        brightYellow: "#ffda62",
        brightBlue: "#a5c2e7",
        brightMagenta: "#d7b5ea",
        brightCyan: "#9bd9d1",
        brightWhite: "#fffdf1"
      }
    });
    const fit = new FitAddon();
    terminal.loadAddon(fit);
    terminalRef.current = terminal;
    fitRef.current = fit;

    if (containerRef.current) {
      terminal.open(containerRef.current);
      requestAnimationFrame(() => {
        try { fit.fit(); } catch { /* The panel may still be hidden. */ }
      });
    }

    const input = terminal.onData(data => {
      const id = terminalIdRef.current;
      if (id !== null) {
        void invoke("terminal_write", { terminalId: id, data }).catch(error => {
          setStatus("Input error: " + String(error));
        });
      }
    });

    const resize = terminal.onResize(({ cols, rows }) => {
      const id = terminalIdRef.current;
      if (id !== null) {
        void invoke("terminal_resize", { terminalId: id, cols, rows }).catch(() => {});
      }
    });

    const observer = new ResizeObserver(() => {
      try { fit.fit(); } catch { /* Ignore transient layout sizes. */ }
    });
    if (containerRef.current) observer.observe(containerRef.current);

    setTerminalReady(true);
    void invoke<TerminalProfile[]>("terminal_profiles")
      .then(found => {
        const available = found.filter(profile => profile.available);
        setProfiles(available);
        const preferred = available.find(profile => profile.isDefault) ?? available[0];
        if (preferred) {
          setSelectedProfile(preferred.id);
          setStatus("Ready · " + preferred.label);
        } else {
          setStatus("No supported shell was detected on this system.");
        }
      })
      .catch(error => setStatus("Local terminal is available in the desktop app only: " + String(error)));

    return () => {
      setTerminalReady(false);
      observer.disconnect();
      input.dispose();
      resize.dispose();
      const id = terminalIdRef.current;
      terminalIdRef.current = null;
      if (id !== null) void invoke("terminal_close", { terminalId: id }).catch(() => {});
      terminal.dispose();
      terminalRef.current = null;
      fitRef.current = null;
    };
  }, []);

  useEffect(() => {
    if (!terminalReady || !selectedProfile || !terminalRef.current || !fitRef.current) return;

    let cancelled = false;
    let poller: ReturnType<typeof setInterval> | undefined;
    let startedId: number | null = null;
    const terminal = terminalRef.current;
    terminal.clear();
    setRunning(false);
    setStatus("Starting local shell…");

    void invoke<number>("terminal_start", {
      profileId: selectedProfile,
      cwd: cwd || null
    }).then(id => {
      if (cancelled) {
        void invoke("terminal_close", { terminalId: id }).catch(() => {});
        return;
      }
      startedId = id;
      terminalIdRef.current = id;
      setRunning(true);
      const selected = profiles.find(profile => profile.id === selectedProfile);
      setStatus("Connected · " + (selected?.label ?? selectedProfile) + " · local machine");
      try { fitRef.current?.fit(); } catch { /* Ignore while resizing. */ }
      void invoke("terminal_resize", {
        terminalId: id,
        cols: terminal.cols,
        rows: terminal.rows
      }).catch(() => {});
      poller = setInterval(() => {
        void invoke<string>("terminal_read", { terminalId: id })
          .then(output => {
            if (output) terminal.write(output);
          })
          .catch(error => {
            if (!cancelled) {
              setStatus("Terminal output stopped: " + String(error));
              setRunning(false);
            }
          });
      }, 35);
      terminal.focus();
    }).catch(error => {
      if (!cancelled) {
        setStatus("Could not start shell: " + String(error));
        terminal.writeln("\r\n\x1b[31m" + String(error) + "\x1b[0m");
      }
    });

    return () => {
      cancelled = true;
      if (poller) clearInterval(poller);
      if (startedId !== null) {
        if (terminalIdRef.current === startedId) terminalIdRef.current = null;
        void invoke("terminal_close", { terminalId: startedId }).catch(() => {});
      }
    };
  }, [cwd, profiles, restartNonce, selectedProfile, terminalReady]);

  return (
    <section className="terminal-panel">
      <div className="terminal-heading">
        <div className="terminal-heading-left">
          <span className="terminal-section-label">TERMINAL</span>
          <span className={running ? "terminal-connection online" : "terminal-connection"} />
          <select
            className="terminal-shell-select"
            value={selectedProfile}
            onChange={event => setSelectedProfile(event.target.value)}
            aria-label="Select local shell"
            disabled={!profiles.length}
          >
            {!profiles.length && <option value="">No shell detected</option>}
            {profiles.map(profile => <option key={profile.id} value={profile.id}>{profile.label}</option>)}
          </select>
          <span className="terminal-local-label">LOCAL</span>
        </div>
        <div className="terminal-heading-actions">
          <button className="icon-button" title="Restart terminal" onClick={() => setRestartNonce(value => value + 1)} disabled={!selectedProfile}>
            <RefreshCw size={14}/>
          </button>
          <button className="icon-button" title="Close terminal panel" onClick={onClose}><X size={15}/></button>
        </div>
      </div>
      <div className="terminal-body terminal-xterm-body">
        <div className="terminal-xterm" ref={containerRef}/>
        {!running && status && <div className="terminal-status">{status}</div>}
      </div>
      <div className="terminal-footer">
        <span><Play size={10}/> Interactive PTY</span>
        <span>{status}</span>
      </div>
    </section>
  );
}
