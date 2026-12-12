import React, { useEffect, useRef, useState } from 'react';
import {
  Files,
  MessageSquare,
  Search,
  GitBranch,
  FolderOpen,
  Settings,
  Sparkles,
  Plus,
  Trash2,
  Send,
  Wrench,
  ChevronRight,
  ChevronDown,
  FilePlus,
  FolderPlus,
  RefreshCw,
  RotateCcw,
  Code2,
  Globe,
  Terminal as TerminalIcon,
  ShieldAlert,
  Check,
  X,
  FileText,
  Folder,
} from 'lucide-react';
import {
  ApprovalMode,
  ChatSession,
  Checkpoint,
  FileNode,
  Message,
  OpenTab,
  PendingApproval,
  PROVIDERS,
  ProviderId,
  RightTab,
  SidebarTab,
  ThemeId,
} from './types';
import { runAgentTurn } from './agent/engine';
import { EditorPane } from './components/EditorPane';
import { TerminalPane } from './components/TerminalPane';
import { BrowserHandle, BrowserPane } from './components/BrowserPane';
import { GitPanel } from './components/GitPanel';
import { SettingsModal } from './components/SettingsModal';

const makeId = () => `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;

function loadJson<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch {
    return fallback;
  }
}

export default function App() {
  const [theme, setTheme] = useState<ThemeId>(() => (localStorage.getItem('antigem_theme') as ThemeId) || 'obsidian');
  const [provider, setProvider] = useState<ProviderId>(
    () => (localStorage.getItem('antigem_provider') as ProviderId) || 'gemini'
  );
  const [model, setModel] = useState<string>(() => localStorage.getItem('antigem_model') || PROVIDERS.gemini.models[0]);
  const [apiKeys, setApiKeys] = useState<Record<ProviderId, string>>(() =>
    loadJson('antigem_keys', { gemini: '', claude: '', openai: '', opencode: '', cli: '' })
  );
  const [baseUrls, setBaseUrls] = useState<Record<ProviderId, string>>(() =>
    loadJson('antigem_urls', {
      gemini: '',
      claude: PROVIDERS.claude.defaultBaseUrl || '',
      openai: PROVIDERS.openai.defaultBaseUrl || '',
      opencode: PROVIDERS.opencode.defaultBaseUrl || '',
      cli: '',
    })
  );
  const [approvalMode, setApprovalMode] = useState<ApprovalMode>(
    () => (localStorage.getItem('antigem_approval') as ApprovalMode) || 'auto'
  );
  const [globalContext, setGlobalContext] = useState<string>(() => localStorage.getItem('antigem_global_ctx') || '');
  const [workspace, setWorkspace] = useState<string>(() => localStorage.getItem('antigem_workspace') || '');

  const [sidebarTab, setSidebarTab] = useState<SidebarTab>('files');
  const [rightTab, setRightTab] = useState<RightTab>('editor');
  const [settingsOpen, setSettingsOpen] = useState(false);

  // File tree & search
  const [tree, setTree] = useState<FileNode[]>([]);
  const [expandedDirs, setExpandedDirs] = useState<Record<string, boolean>>({});
  const [searchQuery, setSearchQuery] = useState('');
  const [searchHits, setSearchHits] = useState<{ file: string; line: number; text: string }[]>([]);

  // Editor tabs
  const [tabs, setTabs] = useState<OpenTab[]>([]);
  const [activeTabPath, setActiveTabPath] = useState<string | null>(null);

  // Chat sessions
  const [sessions, setSessions] = useState<ChatSession[]>(() =>
    loadJson('antigem_sessions', [{ id: 'default', title: 'New Chat', messages: [], checkpoints: [] }])
  );
  const [activeSessionId, setActiveSessionId] = useState<string>(() => sessions[0]?.id || 'default');
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [pendingApproval, setPendingApproval] = useState<PendingApproval | null>(null);

  const browserRef = useRef<BrowserHandle | null>(null);
  const chatEndRef = useRef<HTMLDivElement | null>(null);

  const activeSession = sessions.find((s) => s.id === activeSessionId) || sessions[0];

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
    localStorage.setItem('antigem_theme', theme);
  }, [theme]);

  useEffect(() => {
    localStorage.setItem('antigem_provider', provider);
    localStorage.setItem('antigem_model', model);
    localStorage.setItem('antigem_keys', JSON.stringify(apiKeys));
    localStorage.setItem('antigem_urls', JSON.stringify(baseUrls));
    localStorage.setItem('antigem_approval', approvalMode);
    localStorage.setItem('antigem_global_ctx', globalContext);
    localStorage.setItem('antigem_workspace', workspace);
    localStorage.setItem('antigem_sessions', JSON.stringify(sessions));
  }, [provider, model, apiKeys, baseUrls, approvalMode, globalContext, workspace, sessions]);

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [activeSession?.messages.length, busy]);

  const refreshTree = async (dir = workspace) => {
    if (!dir) return;
    const nodes = await window.antigem.getTree(dir).catch(() => []);
    setTree(nodes);
  };

  useEffect(() => {
    if (workspace) refreshTree(workspace);
  }, [workspace]);

  const openWorkspace = async () => {
    const dir = await window.antigem.selectFolder();
    if (dir) setWorkspace(dir);
  };

  const openFile = async (filePath: string) => {
    const existing = tabs.find((t) => t.path === filePath);
    if (existing) {
      setActiveTabPath(filePath);
      setRightTab('editor');
      return;
    }
    try {
      const content = await window.antigem.readFile(filePath);
      const name = filePath.split(/[\\/]/).pop() || filePath;
      setTabs((prev) => [...prev, { path: filePath, name, content, savedContent: content }]);
      setActiveTabPath(filePath);
      setRightTab('editor');
    } catch (err: any) {
      alert(`Could not open file: ${err?.message || err}`);
    }
  };

  const saveTab = async (filePath: string) => {
    const tab = tabs.find((t) => t.path === filePath);
    if (!tab) return;
    await window.antigem.writeFile(filePath, tab.content);
    setTabs((prev) => prev.map((t) => (t.path === filePath ? { ...t, savedContent: t.content } : t)));
    refreshTree();
  };

  const handleCreateFile = async () => {
    if (!workspace) return;
    const name = prompt('New file name (relative to workspace):');
    if (!name?.trim()) return;
    const sep = workspace.includes('\\') ? '\\' : '/';
    const full = `${workspace.replace(/[\\/]+$/, '')}${sep}${name.trim()}`;
    await window.antigem.writeFile(full, '');
    await refreshTree();
    openFile(full);
  };

  const handleCreateFolder = async () => {
    if (!workspace) return;
    const name = prompt('New folder name (relative to workspace):');
    if (!name?.trim()) return;
    const sep = workspace.includes('\\') ? '\\' : '/';
    const full = `${workspace.replace(/[\\/]+$/, '')}${sep}${name.trim()}`;
    await window.antigem.mkdir(full);
    await refreshTree();
  };

  const appendMessage = (msg: Message) => {
    setSessions((prev) =>
      prev.map((s) => (s.id === activeSessionId ? { ...s, messages: [...s.messages, msg] } : s))
    );
  };

  const addCheckpoint = (cp: Checkpoint) => {
    setSessions((prev) =>
      prev.map((s) =>
        s.id === activeSessionId ? { ...s, checkpoints: [cp, ...(s.checkpoints || [])].slice(0, 20) } : s
      )
    );
  };

  const restoreCheckpoint = async (cp: Checkpoint) => {
    for (const f of cp.files) {
      if (f.previousContent === null) {
        await window.antigem.deletePath(f.path);
      } else {
        await window.antigem.writeFile(f.path, f.previousContent);
      }
      setTabs((prev) =>
        prev.map((t) =>
          t.path === f.path && f.previousContent !== null
            ? { ...t, content: f.previousContent, savedContent: f.previousContent }
            : t
        )
      );
    }
    await refreshTree();
    appendMessage({
      id: makeId(),
      role: 'system',
      text: `Restored checkpoint: ${cp.label}`,
      timestamp: Date.now(),
    });
  };

  const handleSend = async () => {
    const text = input.trim();
    if (!text || busy) return;
    if (provider === 'gemini' && !apiKeys.gemini) {
      setSettingsOpen(true);
      return;
    }

    setInput('');
    const userMsg: Message = { id: makeId(), role: 'user', text, timestamp: Date.now() };
    const historySnapshot = activeSession?.messages || [];

    setSessions((prev) =>
      prev.map((s) =>
        s.id === activeSessionId
          ? {
              ...s,
              title: s.messages.length === 0 ? text.slice(0, 32) : s.title,
              messages: [...s.messages, userMsg],
            }
          : s
      )
    );

    setBusy(true);
    try {
      await runAgentTurn({
        provider,
        model,
        apiKey: apiKeys[provider] || '',
        baseUrl: baseUrls[provider] || '',
        workspace,
        globalContext,
        approvalMode,
        history: historySnapshot,
        userText: text,
        onMessage: appendMessage,
        onCheckpoint: addCheckpoint,
        onFileChanged: async (filePath) => {
          await refreshTree();
          const fresh = await window.antigem.readFile(filePath).catch(() => null);
          if (fresh !== null) {
            setTabs((prev) =>
              prev.map((t) => (t.path === filePath ? { ...t, content: fresh, savedContent: fresh } : t))
            );
          }
        },
        requestApproval: (command) =>
          new Promise((resolve) => {
            setPendingApproval({ command, resolve });
          }),
        browserNavigate: (url) => {
          setRightTab('browser');
          setTimeout(() => browserRef.current?.navigate(url), 50);
        },
        browserInspect: async () => (await browserRef.current?.inspect()) || 'Browser not open',
      });
    } catch (err: any) {
      appendMessage({
        id: makeId(),
        role: 'system',
        text: `Error: ${err?.message || String(err)}`,
        timestamp: Date.now(),
      });
    } finally {
      setBusy(false);
      setPendingApproval(null);
    }
  };

  const renderTreeNodes = (nodes: FileNode[], depth = 0): React.ReactNode =>
    nodes.map((node) => {
      const isOpen = !!expandedDirs[node.path];
      return (
        <div key={node.path}>
          <div
            className="tree-row"
            style={{ paddingLeft: 10 + depth * 14 }}
            onClick={() => {
              if (node.isDirectory) {
                setExpandedDirs((prev) => ({ ...prev, [node.path]: !prev[node.path] }));
              } else {
                openFile(node.path);
              }
            }}
            title={node.path}
          >
            {node.isDirectory ? (
              <>
                {isOpen ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
                <Folder size={13} className="folder-icon" />
              </>
            ) : (
              <>
                <span style={{ width: 13 }} />
                <FileText size={13} className="file-icon" />
              </>
            )}
            <span className="truncate">{node.name}</span>
          </div>
          {node.isDirectory && isOpen && node.children && renderTreeNodes(node.children, depth + 1)}
        </div>
      );
    });

  return (
    <div className="ide-root">
      {/* Top Bar */}
      <header className="topbar">
        <div className="topbar-left">
          <Sparkles size={17} className="accent-icon" />
          <span className="brand-title">AntiGem PC</span>
          <button className="workspace-pill" onClick={openWorkspace}>
            <FolderOpen size={13} />
            <span className="truncate">{workspace || 'Open Workspace Folder'}</span>
          </button>
        </div>

        <div className="topbar-right">
          <select
            className="compact-select"
            value={provider}
            onChange={(e) => {
              const next = e.target.value as ProviderId;
              setProvider(next);
              setModel(PROVIDERS[next].models[0]);
            }}
          >
            {(Object.keys(PROVIDERS) as ProviderId[]).map((pid) => (
              <option key={pid} value={pid}>
                {PROVIDERS[pid].badge}
              </option>
            ))}
          </select>
          <input
            className="compact-model"
            value={model}
            onChange={(e) => setModel(e.target.value)}
            title="Active model"
          />
          <button className="icon-btn" onClick={() => setSettingsOpen(true)} title="Settings">
            <Settings size={15} />
          </button>
        </div>
      </header>

      <div className="ide-body">
        {/* Activity Bar */}
        <nav className="activity-bar">
          <button
            className={`act-btn ${sidebarTab === 'files' ? 'active' : ''}`}
            onClick={() => setSidebarTab('files')}
            title="Explorer"
          >
            <Files size={18} />
          </button>
          <button
            className={`act-btn ${sidebarTab === 'search' ? 'active' : ''}`}
            onClick={() => setSidebarTab('search')}
            title="Search"
          >
            <Search size={18} />
          </button>
          <button
            className={`act-btn ${sidebarTab === 'git' ? 'active' : ''}`}
            onClick={() => setSidebarTab('git')}
            title="Source Control (Git)"
          >
            <GitBranch size={18} />
          </button>
          <button
            className={`act-btn ${sidebarTab === 'chats' ? 'active' : ''}`}
            onClick={() => setSidebarTab('chats')}
            title="Chats & Checkpoints"
          >
            <MessageSquare size={18} />
          </button>
        </nav>

        {/* Left Sidebar */}
        <aside className="sidebar-pane">
          {sidebarTab === 'files' && (
            <div className="sidebar-section">
              <div className="sidebar-header">
                <span>EXPLORER</span>
                <div className="toolbar-actions">
                  <button className="icon-btn" onClick={handleCreateFile} title="New File">
                    <FilePlus size={13} />
                  </button>
                  <button className="icon-btn" onClick={handleCreateFolder} title="New Folder">
                    <FolderPlus size={13} />
                  </button>
                  <button className="icon-btn" onClick={() => refreshTree()} title="Refresh">
                    <RefreshCw size={13} />
                  </button>
                </div>
              </div>
              <div className="tree-scroll">
                {workspace ? (
                  renderTreeNodes(tree)
                ) : (
                  <div className="sidebar-empty">
                    <button className="mini-btn primary" onClick={openWorkspace}>
                      Open Folder
                    </button>
                  </div>
                )}
              </div>
            </div>
          )}

          {sidebarTab === 'search' && (
            <div className="sidebar-section">
              <div className="sidebar-header">
                <span>SEARCH</span>
              </div>
              <form
                className="search-box"
                onSubmit={async (e) => {
                  e.preventDefault();
                  if (!workspace || !searchQuery.trim()) return;
                  const hits = await window.antigem.searchFiles(workspace, searchQuery.trim());
                  setSearchHits(hits);
                }}
              >
                <input
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search in workspace..."
                />
              </form>
              <div className="tree-scroll">
                {searchHits.map((h, i) => (
                  <div
                    key={i}
                    className="search-hit"
                    onClick={() => {
                      const sep = workspace.includes('\\') ? '\\' : '/';
                      openFile(`${workspace.replace(/[\\/]+$/, '')}${sep}${h.file}`);
                    }}
                  >
                    <div className="hit-file">
                      {h.file}:{h.line}
                    </div>
                    <div className="hit-text truncate">{h.text}</div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {sidebarTab === 'git' && <GitPanel workspace={workspace} />}

          {sidebarTab === 'chats' && (
            <div className="sidebar-section">
              <div className="sidebar-header">
                <span>CHATS</span>
                <button
                  className="icon-btn"
                  onClick={() => {
                    const id = makeId();
                    setSessions((prev) => [{ id, title: 'New Chat', messages: [], checkpoints: [] }, ...prev]);
                    setActiveSessionId(id);
                  }}
                  title="New Chat"
                >
                  <Plus size={14} />
                </button>
              </div>
              <div className="tree-scroll">
                {sessions.map((s) => (
                  <div
                    key={s.id}
                    className={`chat-item ${s.id === activeSessionId ? 'active' : ''}`}
                    onClick={() => setActiveSessionId(s.id)}
                  >
                    <MessageSquare size={13} />
                    <span className="truncate">{s.title}</span>
                    {sessions.length > 1 && (
                      <button
                        className="icon-btn"
                        onClick={(e) => {
                          e.stopPropagation();
                          const next = sessions.filter((x) => x.id !== s.id);
                          setSessions(next);
                          if (s.id === activeSessionId) setActiveSessionId(next[0].id);
                        }}
                      >
                        <Trash2 size={12} />
                      </button>
                    )}
                  </div>
                ))}

                {activeSession?.checkpoints && activeSession.checkpoints.length > 0 && (
                  <>
                    <div className="sidebar-header" style={{ marginTop: 12 }}>
                      <span>CHECKPOINTS</span>
                    </div>
                    {activeSession.checkpoints.map((cp) => (
                      <div key={cp.id} className="checkpoint-row">
                        <span className="truncate" title={cp.label}>
                          {cp.label}
                        </span>
                        <button className="mini-btn" onClick={() => restoreCheckpoint(cp)} title="Undo changes">
                          <RotateCcw size={11} /> Restore
                        </button>
                      </div>
                    ))}
                  </>
                )}
              </div>
            </div>
          )}
        </aside>

        {/* Center AI Agent Chat */}
        <section className="chat-pane">
          <div className="chat-messages">
            {(!activeSession || activeSession.messages.length === 0) && (
              <div className="chat-welcome">
                <Sparkles size={32} className="accent-icon" />
                <h3>AntiGem PC Agent</h3>
                <p>
                  Build, edit, run commands, inspect git diffs, and preview live apps in the built-in browser.
                </p>
                <div className="quick-chips">
                  <button onClick={() => setInput('Inspect the workspace files and explain the project structure.')}>
                    Explain workspace
                  </button>
                  <button onClick={() => setInput('Create a modern React + Vite web app and preview it in the browser.')}>
                    Build & preview app
                  </button>
                </div>
              </div>
            )}

            {activeSession?.messages.map((m) => (
              <div key={m.id} className={`msg-bubble ${m.role}`}>
                {m.role === 'tool' && m.toolCard ? (
                  <details className="tool-card">
                    <summary>
                      <Wrench size={12} />
                      <span>{m.toolCard.name}</span>
                      <span className={`status-pill ${m.toolCard.ok ? 'ok' : 'err'}`}>
                        {m.toolCard.ok ? 'OK' : 'ERR'}
                      </span>
                    </summary>
                    <pre className="tool-args">{JSON.stringify(m.toolCard.args, null, 2)}</pre>
                    <pre className="tool-out">{m.toolCard.output}</pre>
                  </details>
                ) : (
                  <div className="msg-text">{m.text}</div>
                )}
              </div>
            ))}
            {busy && <div className="thinking-pill">Agent is working...</div>}
            <div ref={chatEndRef} />
          </div>

          {pendingApproval && (
            <div className="approval-bar">
              <ShieldAlert size={16} />
              <div className="approval-cmd truncate" title={pendingApproval.command}>
                Run command: <code>{pendingApproval.command}</code>
              </div>
              <button
                className="mini-btn primary"
                onClick={() => {
                  pendingApproval.resolve(true);
                  setPendingApproval(null);
                }}
              >
                <Check size={12} /> Allow
              </button>
              <button
                className="mini-btn"
                onClick={() => {
                  pendingApproval.resolve(false);
                  setPendingApproval(null);
                }}
              >
                <X size={12} /> Deny
              </button>
            </div>
          )}

          <div className="chat-input-box">
            <textarea
              rows={2}
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault();
                  handleSend();
                }
              }}
              placeholder="Ask AntiGem PC to code, debug, run terminal commands, or open preview..."
            />
            <button className="send-btn" onClick={handleSend} disabled={busy}>
              <Send size={15} />
            </button>
          </div>
        </section>

        {/* Right Workbench: Editor / Browser / Terminal */}
        <section className="right-pane">
          <div className="right-tabs">
            <button className={`right-tab ${rightTab === 'editor' ? 'active' : ''}`} onClick={() => setRightTab('editor')}>
              <Code2 size={14} /> Editor
            </button>
            <button className={`right-tab ${rightTab === 'browser' ? 'active' : ''}`} onClick={() => setRightTab('browser')}>
              <Globe size={14} /> Browser
            </button>
            <button className={`right-tab ${rightTab === 'terminal' ? 'active' : ''}`} onClick={() => setRightTab('terminal')}>
              <TerminalIcon size={14} /> Terminal
            </button>
          </div>

          <div className="right-content">
            <div className="right-panel" style={{ display: rightTab === 'editor' ? 'flex' : 'none' }}>
              <EditorPane
                tabs={tabs}
                activePath={activeTabPath}
                theme={theme}
                onSelectTab={setActiveTabPath}
                onCloseTab={(path) => {
                  const next = tabs.filter((t) => t.path !== path);
                  setTabs(next);
                  if (activeTabPath === path) setActiveTabPath(next[0]?.path || null);
                }}
                onChangeContent={(path, content) =>
                  setTabs((prev) => prev.map((t) => (t.path === path ? { ...t, content } : t)))
                }
                onSaveTab={saveTab}
              />
            </div>

            <div className="right-panel" style={{ display: rightTab === 'browser' ? 'flex' : 'none' }}>
              <BrowserPane ref={browserRef} />
            </div>

            <div className="right-panel" style={{ display: rightTab === 'terminal' ? 'flex' : 'none' }}>
              <TerminalPane workspace={workspace} visible={rightTab === 'terminal'} />
            </div>
          </div>
        </section>
      </div>

      <SettingsModal
        open={settingsOpen}
        onClose={() => setSettingsOpen(false)}
        provider={provider}
        setProvider={setProvider}
        model={model}
        setModel={setModel}
        apiKeys={apiKeys}
        setApiKeys={setApiKeys}
        baseUrls={baseUrls}
        setBaseUrls={setBaseUrls}
        theme={theme}
        setTheme={setTheme}
        approvalMode={approvalMode}
        setApprovalMode={setApprovalMode}
        globalContext={globalContext}
        setGlobalContext={setGlobalContext}
      />
    </div>
  );
}
