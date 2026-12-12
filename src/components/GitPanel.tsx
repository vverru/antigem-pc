import React, { useEffect, useState } from 'react';
import { GitBranch, RefreshCw, Check, Upload, Download, FileDiff } from 'lucide-react';

interface GitPanelProps {
  workspace: string;
}

export const GitPanel: React.FC<GitPanelProps> = ({ workspace }) => {
  const [branch, setBranch] = useState('');
  const [statusLines, setStatusLines] = useState<string[]>([]);
  const [diffText, setDiffText] = useState('');
  const [commitMsg, setCommitMsg] = useState('');
  const [logMsg, setLogMsg] = useState('');
  const [busy, setBusy] = useState(false);

  const refresh = async () => {
    if (!workspace) return;
    setBusy(true);
    try {
      const br = await window.antigem.gitExec(['rev-parse', '--abbrev-ref', 'HEAD'], workspace);
      setBranch(br.ok ? br.stdout.trim() : 'not a git repo');
      const st = await window.antigem.gitExec(['status', '--porcelain'], workspace);
      setStatusLines(st.ok ? st.stdout.split(/\r?\n/).filter(Boolean) : []);
      const df = await window.antigem.gitExec(['diff'], workspace);
      setDiffText(df.ok ? df.stdout : '');
    } finally {
      setBusy(false);
    }
  };

  useEffect(() => {
    refresh();
  }, [workspace]);

  const runGit = async (args: string[], label: string) => {
    if (!workspace) return;
    setBusy(true);
    const res = await window.antigem.gitExec(args, workspace);
    setLogMsg(res.ok ? `${label}: OK\n${res.stdout}` : `${label} failed:\n${res.stderr || res.stdout}`);
    await refresh();
    setBusy(false);
  };

  if (!workspace) {
    return <div className="sidebar-empty">Open a workspace folder to use Git.</div>;
  }

  return (
    <div className="git-panel">
      <div className="git-header">
        <span className="git-branch">
          <GitBranch size={13} /> {branch || '—'}
        </span>
        <button className="icon-btn" onClick={refresh} disabled={busy} title="Refresh Git">
          <RefreshCw size={13} />
        </button>
      </div>

      <div className="git-commit-box">
        <input
          value={commitMsg}
          onChange={(e) => setCommitMsg(e.target.value)}
          placeholder="Commit message..."
        />
        <div className="git-actions-row">
          <button
            className="mini-btn primary"
            disabled={busy || !commitMsg.trim()}
            onClick={async () => {
              await window.antigem.gitExec(['add', '-A'], workspace);
              await runGit(['commit', '-m', commitMsg.trim()], 'Commit');
              setCommitMsg('');
            }}
          >
            <Check size={12} /> Stage & Commit
          </button>
          <button className="mini-btn" disabled={busy} onClick={() => runGit(['pull'], 'Pull')} title="Pull">
            <Download size={12} /> Pull
          </button>
          <button className="mini-btn" disabled={busy} onClick={() => runGit(['push'], 'Push')} title="Push">
            <Upload size={12} /> Push
          </button>
        </div>
      </div>

      <div className="git-section-title">Changed Files ({statusLines.length})</div>
      <div className="git-files">
        {statusLines.length === 0 ? (
          <div className="sidebar-empty">Working tree clean</div>
        ) : (
          statusLines.map((line, idx) => (
            <div key={idx} className="git-file-row">
              <code>{line.slice(0, 2).trim() || 'M'}</code>
              <span className="truncate">{line.slice(3)}</span>
            </div>
          ))
        )}
      </div>

      {diffText && (
        <>
          <div className="git-section-title">
            <FileDiff size={12} /> Unstaged Diff
          </div>
          <pre className="git-diff">{diffText.slice(0, 6000)}</pre>
        </>
      )}

      {logMsg && <pre className="git-log">{logMsg}</pre>}
    </div>
  );
};
