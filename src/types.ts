export type ProviderId = 'gemini' | 'claude' | 'openai' | 'opencode' | 'cli';
export type ThemeId = 'obsidian' | 'midnight' | 'light';
export type ApprovalMode = 'auto' | 'ask';
export type RightTab = 'editor' | 'browser' | 'terminal';
export type SidebarTab = 'files' | 'chats' | 'git' | 'search';

export interface FileNode {
  name: string;
  path: string;
  isDirectory: boolean;
  children?: FileNode[];
}

export interface OpenTab {
  path: string;
  name: string;
  content: string;
  savedContent: string;
}

export interface ToolCard {
  id: string;
  name: string;
  args: Record<string, any>;
  output?: string;
  ok?: boolean;
}

export interface Message {
  id: string;
  role: 'user' | 'assistant' | 'system' | 'tool';
  text: string;
  toolName?: string;
  toolCard?: ToolCard;
  timestamp: number;
}

export interface Checkpoint {
  id: string;
  label: string;
  timestamp: number;
  files: { path: string; previousContent: string | null }[];
}

export interface ChatSession {
  id: string;
  title: string;
  messages: Message[];
  checkpoints: Checkpoint[];
}

export interface ProviderConfig {
  label: string;
  badge: string;
  models: string[];
  defaultBaseUrl?: string;
}

export const PROVIDERS: Record<ProviderId, ProviderConfig> = {
  gemini: {
    label: 'Antigravity / Gemini',
    badge: 'Gemini',
    models: ['gemini-2.5-flash', 'gemini-2.5-pro', 'gemini-2.0-flash'],
  },
  claude: {
    label: 'Claude Code API',
    badge: 'Claude',
    models: ['claude-sonnet-4-20250514', 'claude-3-7-sonnet-20250219', 'claude-3-5-haiku-20241022'],
    defaultBaseUrl: 'https://api.anthropic.com/v1',
  },
  openai: {
    label: 'OpenAI / Codex API',
    badge: 'Codex',
    models: ['gpt-4o', 'o3-mini', 'codex-mini-latest'],
    defaultBaseUrl: 'https://api.openai.com/v1',
  },
  opencode: {
    label: 'OpenCode / DeepSeek / Ollama',
    badge: 'OpenCode',
    models: ['deepseek-chat', 'deepseek-reasoner', 'qwen2.5-coder:latest'],
    defaultBaseUrl: 'https://api.deepseek.com/v1',
  },
  cli: {
    label: 'Local CLI Agent (agy / claude / codex / opencode)',
    badge: 'CLI',
    models: ['claude', 'agy', 'codex', 'opencode'],
  },
};

export interface PendingApproval {
  command: string;
  resolve: (approved: boolean) => void;
}

declare global {
  interface Window {
    antigem: {
      platform: string;
      exec: (command: string, cwd?: string) => Promise<{ ok: boolean; stdout: string; stderr: string; code: number }>;
      selectFolder: () => Promise<string | null>;
      readFile: (filePath: string) => Promise<string>;
      writeFile: (filePath: string, content: string) => Promise<boolean>;
      deletePath: (targetPath: string) => Promise<boolean>;
      mkdir: (dirPath: string) => Promise<boolean>;
      listDir: (dirPath: string) => Promise<{ name: string; path: string; isDirectory: boolean }[]>;
      getTree: (dirPath: string) => Promise<FileNode[]>;
      searchFiles: (dirPath: string, query: string) => Promise<{ file: string; line: number; text: string }[]>;
      gitExec: (args: string[], cwd: string) => Promise<{ ok: boolean; stdout: string; stderr: string }>;
      detectAgents: () => Promise<Record<string, string | null>>;
      termCreate: (id: string, cwd?: string) => Promise<boolean>;
      termWrite: (id: string, data: string) => Promise<boolean>;
      termKill: (id: string) => Promise<boolean>;
      onTermData: (cb: (payload: { id: string; data: string }) => void) => () => void;
      onTermExit: (cb: (payload: { id: string; code: number }) => void) => () => void;
    };
  }
}
