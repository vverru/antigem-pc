import React, { useEffect, useRef } from 'react';
import { Terminal as XTerm } from '@xterm/xterm';
import { FitAddon } from '@xterm/addon-fit';
import '@xterm/xterm/css/xterm.css';
import { RotateCcw, Trash2 } from 'lucide-react';

interface TerminalPaneProps {
  workspace: string;
  visible: boolean;
}

export const TerminalPane: React.FC<TerminalPaneProps> = ({ workspace, visible }) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const termRef = useRef<XTerm | null>(null);
  const fitRef = useRef<FitAddon | null>(null);
  const termId = 'main-term';

  const startShell = async (cwd: string) => {
    await window.antigem.termCreate(termId, cwd || undefined);
  };

  useEffect(() => {
    if (!containerRef.current) return;
    const xterm = new XTerm({
      cursorBlink: true,
      fontSize: 13,
      fontFamily: 'Consolas, "Cascadia Code", monospace',
      theme: {
        background: '#090b10',
        foreground: '#e5e7eb',
        cursor: '#7c9cff',
      },
      convertEol: true,
    });
    const fit = new FitAddon();
    xterm.loadAddon(fit);
    xterm.open(containerRef.current);
    fit.fit();

    termRef.current = xterm;
    fitRef.current = fit;

    const disposable = xterm.onData((data) => {
      window.antigem.termWrite(termId, data);
    });

    const offData = window.antigem.onTermData(({ id, data }) => {
      if (id === termId) xterm.write(data);
    });

    const offExit = window.antigem.onTermExit(({ id, code }) => {
      if (id === termId) xterm.writeln(`\r\n[shell exited with code ${code}]`);
    });

    startShell(workspace);

    const onResize = () => fit.fit();
    window.addEventListener('resize', onResize);

    return () => {
      window.removeEventListener('resize', onResize);
      disposable.dispose();
      offData();
      offExit();
      window.antigem.termKill(termId);
      xterm.dispose();
    };
  }, []);

  useEffect(() => {
    if (visible) {
      setTimeout(() => fitRef.current?.fit(), 50);
    }
  }, [visible]);

  useEffect(() => {
    if (workspace) {
      window.antigem.termWrite(termId, `cd "${workspace}"\r`);
    }
  }, [workspace]);

  return (
    <div className="terminal-pane">
      <div className="pane-toolbar">
        <span className="toolbar-title">Terminal ({window.antigem.platform === 'win32' ? 'PowerShell' : 'Bash'})</span>
        <div className="toolbar-actions">
          <button className="mini-btn" onClick={() => termRef.current?.clear()} title="Clear">
            <Trash2 size={12} /> Clear
          </button>
          <button className="mini-btn" onClick={() => startShell(workspace)} title="Restart Shell">
            <RotateCcw size={12} /> Restart
          </button>
        </div>
      </div>
      <div className="xterm-container" ref={containerRef} />
    </div>
  );
};
