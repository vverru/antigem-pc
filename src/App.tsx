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

type ProviderId = 'gemini' | 'claude' | 'openai' | 'opencode';

interface ProviderConfig {
  label: string;
  models: string[];
  defaultBaseUrl?: string;
}

const PROVIDERS: Record<ProviderId, ProviderConfig> = {
  gemini: {
    label: 'Gemini / Antigravity',
    models: ['gemini-2.5-flash', 'gemini-2.5-pro', 'gemini-2.0-flash'],
  },
  claude: {
    label: 'Claude / Claude Code',
    models: ['claude-sonnet-4-20250514', 'claude-3-7-sonnet-20250219', 'claude-3-5-haiku-20241022'],
    defaultBaseUrl: 'https://api.anthropic.com/v1',
  },
  openai: {
    label: 'OpenAI / Codex',
    models: ['gpt-4o', 'o3-mini', 'codex-mini-latest'],
    defaultBaseUrl: 'https://api.openai.com/v1',
  },
  opencode: {
    label: 'OpenCode / Custom (DeepSeek, Ollama, OpenRouter)',
    models: ['deepseek-chat', 'deepseek-reasoner', 'qwen2.5-coder:latest'],
    defaultBaseUrl: 'https://api.deepseek.com/v1',
  },
};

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
  const [provider, setProvider] = useState<ProviderId>(
    () => (localStorage.getItem('antigem_provider') as ProviderId) || 'gemini'
  );
  const [model, setModel] = useState<string>(
    () => localStorage.getItem('antigem_model') || PROVIDERS.gemini.models[0]
  );
  const [apiKeys, setApiKeys] = useState<Record<string, string>>(() => {
    const saved = localStorage.getItem('antigem_api_keys');
    return saved ? JSON.parse(saved) : {};
  });
  const [baseUrl, setBaseUrl] = useState<string>(
    () => localStorage.getItem('antigem_base_url') || PROVIDERS.opencode.defaultBaseUrl || ''
  );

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
            text: 'AntiGem PC ready. Choose your provider (Gemini, Claude, Codex, OpenCode) in Settings.',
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
  const currentApiKey = apiKeys[provider] || '';

  useEffect(() => {
    localStorage.setItem('antigem_chats', JSON.stringify(chats));
  }, [chats]);

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [activeChat?.messages]);

  const handleProviderChange = (next: ProviderId) => {
    setProvider(next);
    localStorage.setItem('antigem_provider', next);
    const defaultModel = PROVIDERS[next].models[0];
    setModel(defaultModel);
    localStorage.setItem('antigem_model', defaultModel);
    if (PROVIDERS[next].defaultBaseUrl) {
      setBaseUrl(PROVIDERS[next].defaultBaseUrl!);
      localStorage.setItem('antigem_base_url', PROVIDERS[next].defaultBaseUrl!);
    }
  };

  const handleModelChange = (next: string) => {
    setModel(next);
    localStorage.setItem('antigem_model', next);
  };

  const saveApiKey = (val: string) => {
    const updated = { ...apiKeys, [provider]: val };
    setApiKeys(updated);
    localStorage.setItem('antigem_api_keys', JSON.stringify(updated));
  };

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
    if (name === 'run_command') return window.antigem.exec(args.command, workspace || undefined);
    if (name === 'read_file') return { content: await window.antigem.readFile(args.path) };
    if (name === 'write_file') {
      await window.antigem.writeFile(args.path, args.content);
      return { ok: true, path: args.path };
    }
    if (name === 'list_dir') return { entries: await window.antigem.listDir(args.path || workspace || '.') };
    return { error: `Unknown tool: ${name}` };
  };

  const sendMessage = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!input.trim() || loading) return;
    if (!currentApiKey && provider !== 'opencode') {
      setShowSettings(true);
      return;
    }

    const userText = input.trim();
    setInput('');
    updateActiveMessages((prev) => [...prev, { role: 'user', text: userText }]);
    setLoading(true);

    const sysPrompt = `You are AntiGem PC, an AI coding and terminal agent running on ${window.antigem.platform}. Current workspace: ${workspace || 'none'}.`;

    try {
      if (provider === 'gemini') {
        const ai = new GoogleGenAI({ apiKey: currentApiKey });
        const contents: any[] = [{ role: 'user', parts: [{ text: userText }] }];

        for (let step = 0; step < 8; step++) {
          const response = await ai.models.generateContent({
            model,
            contents,
            config: {
              systemInstruction: sysPrompt,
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
              toolResponses.push({ functionResponse: { name: toolName, response: result } });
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
      } else if (provider === 'claude') {
        const res = await fetch('https://api.anthropic.com/v1/messages', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-api-key': currentApiKey,
            'anthropic-version': '2023-06-01',
          },
          body: JSON.stringify({
            model,
            max_tokens: 4096,
            system: sysPrompt,
            messages: [{ role: 'user', content: userText }],
          }),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error?.message || res.statusText);
        const text = data.content?.map((c: any) => c.text).join('\n') || '(No response)';
        updateActiveMessages((prev) => [...prev, { role: 'assistant', text }]);
      } else {
        const endpoint = `${(baseUrl || 'https://api.openai.com/v1').replace(/\/$/, '')}/chat/completions`;
        const res = await fetch(endpoint, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            ...(currentApiKey ? { Authorization: `Bearer ${currentApiKey}` } : {}),
          },
          body: JSON.stringify({
            model,
            messages: [
              { role: 'system', content: sysPrompt },
              { role: 'user', content: userText },
            ],
          }),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error?.message || res.statusText);
        const text = data.choices?.[0]?.message?.content || '(No response)';
        updateActiveMessages((prev) => [...prev, { role: 'assistant', text }]);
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
            <span>Settings ({PROVIDERS[provider].label.split(' ')[0]})</span>
          </button>
        </div>
      </aside>

      <main className="main-area">
        {showSettings && (
          <div className="settings-bar">
            <label>
              Provider:
              <select value={provider} onChange={(e) => handleProviderChange(e.target.value as ProviderId)}>
                {(Object.keys(PROVIDERS) as ProviderId[]).map((p) => (
                  <option key={p} value={p}>
                    {PROVIDERS[p].label}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Model:
              <select value={model} onChange={(e) => handleModelChange(e.target.value)}>
                {PROVIDERS[provider].models.map((m) => (
                  <option key={m} value={m}>
                    {m}
                  </option>
                ))}
              </select>
            </label>
            <label>
              API Key:
              <input
                type="password"
                value={currentApiKey}
                onChange={(e) => saveApiKey(e.target.value)}
                placeholder="API Key..."
              />
            </label>
            {provider === 'opencode' && (
              <label>
                Base URL:
                <input
                  value={baseUrl}
                  onChange={(e) => {
                    setBaseUrl(e.target.value);
                    localStorage.setItem('antigem_base_url', e.target.value);
                  }}
                  placeholder="https://api.deepseek.com/v1"
                />
              </label>
            )}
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
            placeholder={`Ask ${PROVIDERS[provider].label} (${model})...`}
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
