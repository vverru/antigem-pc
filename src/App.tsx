import React, { useState, useRef, useEffect } from 'react';
import { GoogleGenAI, Type, FunctionDeclaration } from '@google/genai';
import {
  Terminal,
  FolderOpen,
  Send,
  Settings,
  Sparkles,
  Play,
  Trash2,
  Plus,
  MessageSquare,
  Wrench,
} from 'lucide-react';

declare global {
  interface Window {
    antigem: {
      platform: string;
      exec: (command: string, cwd?: string) => Promise<{ ok: boolean; stdout: string; stderr: string; code: number }>;
      selectFolder: () => Promise<string | null>;
      readFile: (filePath: string) => Promise<string>;
      writeFile: (filePath: string, content: string) => Promise<boolean>;
      listDir: (dirPath: string) => Promise<{ name: string; isDirectory: boolean }[]>;
    };
  }
}

interface Message {
  role: 'user' | 'assistant' | 'system' | 'tool';
  text: string;
  toolName?: string;
}

interface ChatSession {
  id: string;
  title: string;
  messages: Message[];
}

const agentTools: FunctionDeclaration[] = [
  {
    name: 'run_command',
    description: 'Run a shell command (PowerShell on Windows, bash on Unix) in the workspace.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        command: { type: Type.STRING, description: 'The command to execute' },
      },
      required: ['command'],
    },
  },
  {
    name: 'read_file',
    description: 'Read the contents of a file at the given path.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        path: { type: Type.STRING, description: 'Absolute or workspace-relative file path' },
      },
      required: ['path'],
    },
  },
  {
    name: 'write_file',
    description: 'Write or overwrite a file with the given content.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        path: { type: Type.STRING, description: 'Absolute or workspace-relative file path' },
        content: { type: Type.STRING, description: 'Full file content' },
      },
      required: ['path', 'content'],
    },
  },
  {
    name: 'list_dir',
    description: 'List files and directories in a folder.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        path: { type: Type.STRING, description: 'Directory path' },
      },
      required: ['path'],
    },
  },
];

export default function App() {
  const [apiKey, setApiKey] = useState(() => localStorage.getItem('gemini_api_key') || '');
  const [model, setModel] = useState('gemini-2.5-flash');
  const [workspace, setWorkspace] = useState<string>('');
  const [chats, setChats] = useState<ChatSession[]>(() => {
    const saved = localStorage.getItem('antigem_chats');
    if (saved) return JSON.parse(saved);
    return [
      {
        id: 'default',
        title: 'New Chat',
        messages: [
          {
            role: 'system',
            text: 'AntiGem PC ready. Set your Gemini API Key in Settings and open a workspace folder.',
          },
        ],
      },
    ];
  });
  const [activeChatId, setActiveChatId] = useState<string>(() => chats[0]?.id || 'default');
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  const [showTerminal, setShowTerminal] = useState(true);
  const [termCmd, setTermCmd] = useState('');
  const [termLog, setTermLog] = useState<string[]>([]);
  const chatEndRef = useRef<HTMLDivElement>(null);

  const activeChat = chats.find((c) => c.id === activeChatId) || chats[0];

  useEffect(() => {
    localStorage.setItem('antigem_chats', JSON.stringify(chats));
  }, [chats]);

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [activeChat?.messages]);

  const updateActiveMessages = (updater: (prev: Message[]) => Message[]) => {
    setChats((prev) =>
      prev.map((c) => (c.id === activeChat.id ? { ...c, messages: updater(c.messages) } : c))
    );
  };

  const createNewChat = () => {
    const id = Date.now().toString();
    setChats((prev) => [
      { id, title: `Chat ${prev.length + 1}`, messages: [{ role: 'system', text: 'New chat started.' }] },
      ...prev,
    ]);
    setActiveChatId(id);
  };

  const deleteChat = (id: string) => {
    setChats((prev) => {
      const next = prev.filter((c) => c.id !== id);
      if (next.length === 0) {
        const fallback = { id: Date.now().toString(), title: 'New Chat', messages: [] };
        setActiveChatId(fallback.id);
        return [fallback];
      }
      if (activeChatId === id) setActiveChatId(next[0].id);
      return next;
    });
  };

  const saveApiKey = (val: string) => {
    setApiKey(val);
    localStorage.setItem('gemini_api_key', val);
  };

  const handleSelectWorkspace = async () => {
    const dir = await window.antigem.selectFolder();
    if (dir) setWorkspace(dir);
  };

  const runTerminalCommand = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!termCmd.trim()) return;
    const cmd = termCmd.trim();
    setTermCmd('');
    setTermLog((prev) => [...prev, `$ ${cmd}`]);
    const res = await window.antigem.exec(cmd, workspace || undefined);
    if (res.stdout) setTermLog((prev) => [...prev, res.stdout.trimEnd()]);
    if (res.stderr) setTermLog((prev) => [...prev, `[err] ${res.stderr.trimEnd()}`]);
  };

  const executeToolCall = async (name: string, args: Record<string, any>) => {
    if (name === 'run_command') {
      const res = await window.antigem.exec(args.command, workspace || undefined);
      return res;
    }
    if (name === 'read_file') {
      const content = await window.antigem.readFile(args.path);
      return { content };
    }
    if (name === 'write_file') {
      await window.antigem.writeFile(args.path, args.content);
      return { ok: true, path: args.path };
    }
    if (name === 'list_dir') {
      const entries = await window.antigem.listDir(args.path || workspace || '.');
      return { entries };
    }
    return { error: `Unknown tool: ${name}` };
  };

  const sendMessage = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!input.trim() || loading) return;
    if (!apiKey) {
      setShowSettings(true);
      return;
    }

    const userText = input.trim();
    setInput('');
    updateActiveMessages((prev) => [...prev, { role: 'user', text: userText }]);
    setLoading(true);

    try {
      const ai = new GoogleGenAI({ apiKey });
      const contents: any[] = [{ role: 'user', parts: [{ text: userText }] }];

      for (let step = 0; step < 8; step++) {
        const response = await ai.models.generateContent({
          model,
          contents,
          config: {
            systemInstruction: `You are AntiGem PC, an AI coding and terminal agent running on ${window.antigem.platform}. Current workspace: ${workspace || 'none'}. Use tools to inspect files or run commands when needed.`,
            tools: [{ functionDeclarations: agentTools }],
          },
        });

        const calls = response.functionCalls;
        if (calls && calls.length > 0) {
          contents.push(response.candidates?.[0]?.content);
          const toolResponses: any[] = [];

          for (const call of calls) {
            const toolName = call.name || 'unknown';
            const args = (call.args || {}) as Record<string, any>;
            updateActiveMessages((prev) => [
              ...prev,
              { role: 'tool', toolName, text: JSON.stringify(args) },
            ]);
            const result = await executeToolCall(toolName, args);
            toolResponses.push({
              functionResponse: {
                name: toolName,
                response: result,
              },
            });
          }

          contents.push({ role: 'user', parts: toolResponses });
          continue;
        }

        updateActiveMessages((prev) => [
          ...prev,
          { role: 'assistant', text: response.text || '(No response)' },
        ]);
        break;
      }
    } catch (err: any) {
      updateActiveMessages((prev) => [
        ...prev,
        { role: 'system', text: `Error: ${err.message || String(err)}` },
      ]);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <div className="brand">
          <Sparkles size={20} />
          <span>AntiGem PC</span>
        </div>

        <button className="side-btn" onClick={createNewChat}>
          <Plus size={16} />
          <span>New Chat</span>
        </button>

        <div className="chat-history">
          {chats.map((c) => (
            <div
              key={c.id}
              className={`chat-item ${c.id === activeChat.id ? 'active' : ''}`}
              onClick={() => setActiveChatId(c.id)}
            >
              <MessageSquare size={14} />
              <span>{c.title}</span>
              <Trash2
                size={13}
                className="del-icon"
                onClick={(e) => {
                  e.stopPropagation();
                  deleteChat(c.id);
                }}
              />
            </div>
          ))}
        </div>

        <div className="side-footer">
          <button className="side-btn" onClick={handleSelectWorkspace}>
            <FolderOpen size={16} />
            <span>{workspace ? workspace.split(/[\\/]/).pop() : 'Open Workspace'}</span>
          </button>

          <button className="side-btn" onClick={() => setShowTerminal((v) => !v)}>
            <Terminal size={16} />
            <span>{showTerminal ? 'Hide Terminal' : 'Show Terminal'}</span>
          </button>

          <button className="side-btn" onClick={() => setShowSettings((v) => !v)}>
            <Settings size={16} />
            <span>Settings</span>
          </button>
        </div>
      </aside>

      <main className="main-area">
        {showSettings && (
          <div className="settings-bar">
            <label>
              Gemini API Key:
              <input
                type="password"
                value={apiKey}
                onChange={(e) => saveApiKey(e.target.value)}
                placeholder="AIza..."
              />
            </label>
            <label>
              Model:
              <select value={model} onChange={(e) => setModel(e.target.value)}>
                <option value="gemini-2.5-flash">gemini-2.5-flash</option>
                <option value="gemini-2.5-pro">gemini-2.5-pro</option>
              </select>
            </label>
          </div>
        )}

        <div className="chat-list">
          {activeChat.messages.map((m, i) => (
            <div key={i} className={`msg msg-${m.role}`}>
              <div className="msg-role">
                {m.role === 'tool' ? (
                  <span className="tool-badge">
                    <Wrench size={11} /> {m.toolName}
                  </span>
                ) : (
                  m.role.toUpperCase()
                )}
              </div>
              <pre className="msg-body">{m.text}</pre>
            </div>
          ))}
          {loading && <div className="msg msg-system">Thinking...</div>}
          <div ref={chatEndRef} />
        </div>

        <form className="chat-input-row" onSubmit={sendMessage}>
          <input
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder="Ask AntiGem PC..."
          />
          <button type="submit" disabled={loading}>
            <Send size={16} />
          </button>
        </form>

        {showTerminal && (
          <div className="terminal-panel">
            <div className="terminal-header">
              <Terminal size={14} />
              <span>Terminal ({workspace || 'default cwd'})</span>
            </div>
            <div className="terminal-output">
              {termLog.map((line, i) => (
                <div key={i}>{line}</div>
              ))}
            </div>
            <form className="terminal-input" onSubmit={runTerminalCommand}>
              <span>&gt;</span>
              <input
                value={termCmd}
                onChange={(e) => setTermCmd(e.target.value)}
                placeholder="Enter PowerShell / bash command..."
              />
              <button type="submit">
                <Play size={14} />
              </button>
            </form>
          </div>
        )}
      </main>
    </div>
  );
}
