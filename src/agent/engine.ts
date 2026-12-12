import { GoogleGenAI, Type, FunctionDeclaration } from '@google/genai';
import { ApprovalMode, Checkpoint, Message, ProviderId } from '../types';

export interface AgentRunContext {
  provider: ProviderId;
  model: string;
  apiKey: string;
  baseUrl: string;
  workspace: string;
  globalContext: string;
  approvalMode: ApprovalMode;
  history: Message[];
  userText: string;
  onMessage: (msg: Message) => void;
  onCheckpoint: (cp: Checkpoint) => void;
  onFileChanged: (filePath: string) => void;
  requestApproval: (command: string) => Promise<boolean>;
  browserNavigate: (url: string) => void;
  browserInspect: () => Promise<string>;
}

const TOOL_SPECS = [
  {
    name: 'list_dir',
    description: 'List files and directories inside a folder.',
    parameters: {
      type: 'object',
      properties: { path: { type: 'string', description: 'Directory path (relative to workspace or absolute)' } },
      required: ['path'],
    },
  },
  {
    name: 'read_file',
    description: 'Read a file from disk.',
    parameters: {
      type: 'object',
      properties: { path: { type: 'string', description: 'File path' } },
      required: ['path'],
    },
  },
  {
    name: 'write_file',
    description: 'Create or overwrite a file with full content.',
    parameters: {
      type: 'object',
      properties: {
        path: { type: 'string', description: 'File path' },
        content: { type: 'string', description: 'Full file content' },
      },
      required: ['path', 'content'],
    },
  },
  {
    name: 'edit_file',
    description: 'Replace an exact target snippet inside an existing file with a replacement snippet.',
    parameters: {
      type: 'object',
      properties: {
        path: { type: 'string', description: 'File path' },
        target: { type: 'string', description: 'Exact existing text to replace' },
        replacement: { type: 'string', description: 'Replacement text' },
      },
      required: ['path', 'target', 'replacement'],
    },
  },
  {
    name: 'search_files',
    description: 'Search for a text query across files in the workspace.',
    parameters: {
      type: 'object',
      properties: { query: { type: 'string', description: 'Text to search for' } },
      required: ['query'],
    },
  },
  {
    name: 'run_command',
    description: 'Run a shell command (PowerShell on Windows, bash on Unix) in the workspace.',
    parameters: {
      type: 'object',
      properties: { command: { type: 'string', description: 'Command to run' } },
      required: ['command'],
    },
  },
  {
    name: 'browser_navigate',
    description: 'Navigate the built-in AntiGem Browser preview to a URL (e.g. http://localhost:5173).',
    parameters: {
      type: 'object',
      properties: { url: { type: 'string', description: 'URL to open' } },
      required: ['url'],
    },
  },
  {
    name: 'browser_inspect',
    description: 'Read the current URL, title, and visible text from the built-in browser preview.',
    parameters: {
      type: 'object',
      properties: {},
      required: [],
    },
  },
];

const geminiTools: FunctionDeclaration[] = TOOL_SPECS.map((t) => ({
  name: t.name,
  description: t.description,
  parameters: {
    type: Type.OBJECT,
    properties: Object.fromEntries(
      Object.entries(t.parameters.properties).map(([k, v]) => [k, { type: Type.STRING, description: v.description }])
    ),
    required: t.parameters.required,
  },
}));

function resolvePath(workspace: string, target: string): string {
  if (!target || target === '.') return workspace || '.';
  if (/^[a-zA-Z]:[\\/]/.test(target) || target.startsWith('/')) return target;
  if (!workspace) return target;
  const sep = workspace.includes('\\') ? '\\' : '/';
  return `${workspace.replace(/[\\/]+$/, '')}${sep}${target.replace(/^[\\/]+/, '')}`;
}

function makeId() {
  return `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

async function executeTool(
  name: string,
  args: Record<string, any>,
  ctx: AgentRunContext,
  checkpointFiles: { path: string; previousContent: string | null }[]
): Promise<{ ok: boolean; output: string }> {
  try {
    if (name === 'list_dir') {
      const target = resolvePath(ctx.workspace, args.path || '.');
      const items = await window.antigem.listDir(target);
      return { ok: true, output: items.map((i) => `${i.isDirectory ? '[DIR]' : '[FILE]'} ${i.name}`).join('\n') || '(empty)' };
    }
    if (name === 'read_file') {
      const target = resolvePath(ctx.workspace, args.path);
      const content = await window.antigem.readFile(target);
      return { ok: true, output: content.slice(0, 14000) };
    }
    if (name === 'write_file') {
      const target = resolvePath(ctx.workspace, args.path);
      const prev = await window.antigem.readFile(target).catch(() => null);
      if (!checkpointFiles.some((f) => f.path === target)) {
        checkpointFiles.push({ path: target, previousContent: prev });
      }
      await window.antigem.writeFile(target, args.content ?? '');
      ctx.onFileChanged(target);
      return { ok: true, output: `Wrote ${target} (${(args.content ?? '').length} chars)` };
    }
    if (name === 'edit_file') {
      const target = resolvePath(ctx.workspace, args.path);
      const prev = await window.antigem.readFile(target);
      if (!prev.includes(args.target)) {
        return { ok: false, output: `Target snippet not found in ${target}` };
      }
      if (!checkpointFiles.some((f) => f.path === target)) {
        checkpointFiles.push({ path: target, previousContent: prev });
      }
      const next = prev.replace(args.target, args.replacement ?? '');
      await window.antigem.writeFile(target, next);
      ctx.onFileChanged(target);
      return { ok: true, output: `Edited ${target}` };
    }
    if (name === 'search_files') {
      if (!ctx.workspace) return { ok: false, output: 'No workspace selected.' };
      const hits = await window.antigem.searchFiles(ctx.workspace, args.query || '');
      return {
        ok: true,
        output: hits.length ? hits.map((h) => `${h.file}:${h.line}: ${h.text}`).join('\n') : 'No matches found.',
      };
    }
    if (name === 'run_command') {
      const cmd = String(args.command || '');
      if (ctx.approvalMode === 'ask') {
        const approved = await ctx.requestApproval(cmd);
        if (!approved) {
          return { ok: false, output: 'Command denied by user.' };
        }
      }
      const res = await window.antigem.exec(cmd, ctx.workspace || undefined);
      const combined = [res.stdout, res.stderr].filter(Boolean).join('\n').trim();
      return { ok: res.ok, output: combined || `Exit code ${res.code}` };
    }
    if (name === 'browser_navigate') {
      ctx.browserNavigate(String(args.url || 'http://localhost:5173'));
      return { ok: true, output: `Navigated built-in browser to ${args.url}` };
    }
    if (name === 'browser_inspect') {
      const info = await ctx.browserInspect();
      return { ok: true, output: info };
    }
    return { ok: false, output: `Unknown tool: ${name}` };
  } catch (err: any) {
    return { ok: false, output: err?.message || String(err) };
  }
}

export async function runAgentTurn(ctx: AgentRunContext): Promise<void> {
  const checkpointFiles: { path: string; previousContent: string | null }[] = [];
  const sysPrompt = [
    `You are AntiGem PC, an expert AI coding & desktop agent on ${window.antigem.platform}.`,
    `Active workspace: ${ctx.workspace || 'None selected'}.`,
    `Use tools to inspect files, edit code, run commands, and preview in the built-in browser.`,
    ctx.globalContext.trim() ? `\nGlobal user instructions:\n${ctx.globalContext.trim()}` : '',
  ].join('\n');

  const emitTool = (name: string, args: Record<string, any>, output: string, ok: boolean) => {
    ctx.onMessage({
      id: makeId(),
      role: 'tool',
      toolName: name,
      text: output,
      toolCard: { id: makeId(), name, args, output, ok },
      timestamp: Date.now(),
    });
  };

  if (ctx.provider === 'cli') {
    const cliTool = ctx.model || 'claude';
    const escaped = ctx.userText.replace(/"/g, '\\"');
    const cmd =
      cliTool === 'claude'
        ? `claude -p "${escaped}"`
        : cliTool === 'codex'
          ? `codex exec "${escaped}"`
          : cliTool === 'opencode'
            ? `opencode run "${escaped}"`
            : `agy "${escaped}"`;
    const res = await window.antigem.exec(cmd, ctx.workspace || undefined);
    emitTool('cli_agent', { cli: cliTool, command: cmd }, [res.stdout, res.stderr].filter(Boolean).join('\n') || `Exit ${res.code}`, res.ok);
    ctx.onMessage({
      id: makeId(),
      role: 'assistant',
      text: res.ok ? (res.stdout || 'CLI task finished.') : `CLI error (${res.code}):\n${res.stderr || res.stdout}`,
      timestamp: Date.now(),
    });
    return;
  }

  if (ctx.provider === 'gemini') {
    const ai = new GoogleGenAI({ apiKey: ctx.apiKey });
    const contents: any[] = [
      ...ctx.history
        .filter((m) => m.role === 'user' || m.role === 'assistant')
        .slice(-16)
        .map((m) => ({ role: m.role === 'assistant' ? 'model' : 'user', parts: [{ text: m.text }] })),
      { role: 'user', parts: [{ text: ctx.userText }] },
    ];

    for (let step = 0; step < 12; step++) {
      const response = await ai.models.generateContent({
        model: ctx.model,
        contents,
        config: {
          systemInstruction: sysPrompt,
          tools: [{ functionDeclarations: geminiTools }],
        },
      });

      const calls = response.functionCalls;
      if (calls && calls.length > 0) {
        const modelParts = response.candidates?.[0]?.content?.parts || [];
        contents.push({ role: 'model', parts: modelParts });

        const fnResponses: any[] = [];
        for (const call of calls) {
          const name = call.name || 'unknown';
          const args = (call.args || {}) as Record<string, any>;
          const result = await executeTool(name, args, ctx, checkpointFiles);
          emitTool(name, args, result.output, result.ok);
          fnResponses.push({
            functionResponse: { name, response: { ok: result.ok, result: result.output } },
          });
        }
        contents.push({ role: 'user', parts: fnResponses });
      } else {
        ctx.onMessage({
          id: makeId(),
          role: 'assistant',
          text: response.text || '(No response)',
          timestamp: Date.now(),
        });
        break;
      }
    }
  } else if (ctx.provider === 'claude') {
    const base = (ctx.baseUrl || 'https://api.anthropic.com/v1').replace(/\/$/, '');
    const msgs: any[] = [
      ...ctx.history
        .filter((m) => m.role === 'user' || m.role === 'assistant')
        .slice(-16)
        .map((m) => ({ role: m.role, content: m.text })),
      { role: 'user', content: ctx.userText },
    ];
    const claudeTools = TOOL_SPECS.map((t) => ({ name: t.name, description: t.description, input_schema: t.parameters }));

    for (let step = 0; step < 12; step++) {
      const res = await fetch(`${base}/messages`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-api-key': ctx.apiKey,
          'anthropic-version': '2023-06-01',
          'anthropic-dangerous-direct-browser-access': 'true',
        },
        body: JSON.stringify({ model: ctx.model, max_tokens: 4096, system: sysPrompt, tools: claudeTools, messages: msgs }),
      });
      if (!res.ok) throw new Error(`Claude API ${res.status}: ${await res.text()}`);
      const data = await res.json();
      const blocks: any[] = data.content || [];
      msgs.push({ role: 'assistant', content: blocks });

      const toolUses = blocks.filter((b) => b.type === 'tool_use');
      if (toolUses.length > 0) {
        const toolResults: any[] = [];
        for (const tu of toolUses) {
          const result = await executeTool(tu.name, tu.input || {}, ctx, checkpointFiles);
          emitTool(tu.name, tu.input || {}, result.output, result.ok);
          toolResults.push({ type: 'tool_result', tool_use_id: tu.id, content: result.output });
        }
        msgs.push({ role: 'user', content: toolResults });
      } else {
        const text = blocks.filter((b) => b.type === 'text').map((b) => b.text).join('\n');
        ctx.onMessage({ id: makeId(), role: 'assistant', text: text || '(No response)', timestamp: Date.now() });
        break;
      }
    }
  } else {
    const defaultBase = ctx.provider === 'openai' ? 'https://api.openai.com/v1' : 'https://api.deepseek.com/v1';
    const base = (ctx.baseUrl || defaultBase).replace(/\/$/, '');
    const msgs: any[] = [
      { role: 'system', content: sysPrompt },
      ...ctx.history
        .filter((m) => m.role === 'user' || m.role === 'assistant')
        .slice(-16)
        .map((m) => ({ role: m.role, content: m.text })),
      { role: 'user', content: ctx.userText },
    ];
    const openAiTools = TOOL_SPECS.map((t) => ({ type: 'function', function: t }));

    for (let step = 0; step < 12; step++) {
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (ctx.apiKey) headers.Authorization = `Bearer ${ctx.apiKey}`;
      const res = await fetch(`${base}/chat/completions`, {
        method: 'POST',
        headers,
        body: JSON.stringify({ model: ctx.model, messages: msgs, tools: openAiTools }),
      });
      if (!res.ok) throw new Error(`API ${res.status}: ${await res.text()}`);
      const data = await res.json();
      const choice = data.choices?.[0]?.message;
      if (!choice) throw new Error('Empty response from provider');
      msgs.push(choice);

      if (choice.tool_calls && choice.tool_calls.length > 0) {
        for (const tc of choice.tool_calls) {
          const name = tc.function?.name || 'unknown';
          const args = JSON.parse(tc.function?.arguments || '{}');
          const result = await executeTool(name, args, ctx, checkpointFiles);
          emitTool(name, args, result.output, result.ok);
          msgs.push({ role: 'tool', tool_call_id: tc.id, content: result.output });
        }
      } else {
        ctx.onMessage({ id: makeId(), role: 'assistant', text: choice.content || '(No response)', timestamp: Date.now() });
        break;
      }
    }
  }

  if (checkpointFiles.length > 0) {
    ctx.onCheckpoint({
      id: makeId(),
      label: `${checkpointFiles.length} file(s) before "${ctx.userText.slice(0, 36)}"`,
      timestamp: Date.now(),
      files: checkpointFiles,
    });
  }
}
