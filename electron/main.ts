import { app, BrowserWindow, ipcMain, dialog } from 'electron';
import path from 'path';
import fs from 'fs/promises';
import { exec, spawn, ChildProcessWithoutNullStreams } from 'child_process';
import { promisify } from 'util';

const execAsync = promisify(exec);

let mainWindow: BrowserWindow | null = null;
const terminals = new Map<string, ChildProcessWithoutNullStreams>();

const IGNORED_DIRS = new Set(['node_modules', '.git', 'dist', 'dist-electron', 'release', '.next', '__pycache__']);

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 960,
    minHeight: 640,
    backgroundColor: '#0b0e14',
    title: 'AntiGem PC',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      webviewTag: true,
    },
  });

  if (process.env.VITE_DEV_SERVER_URL) {
    mainWindow.loadURL(process.env.VITE_DEV_SERVER_URL);
  } else {
    mainWindow.loadFile(path.join(__dirname, '../dist/index.html'));
  }
}

app.whenReady().then(() => {
  createWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  for (const proc of terminals.values()) {
    try { proc.kill(); } catch {}
  }
  terminals.clear();
  if (process.platform !== 'darwin') app.quit();
});

// IPC: Run shell command
ipcMain.handle('shell:exec', async (_event, { command, cwd }: { command: string; cwd?: string }) => {
  try {
    const shell = process.platform === 'win32' ? 'powershell.exe' : '/bin/bash';
    const { stdout, stderr } = await execAsync(command, {
      cwd: cwd || process.cwd(),
      shell,
      maxBuffer: 1024 * 1024 * 8,
    });
    return { ok: true, stdout, stderr, code: 0 };
  } catch (err: any) {
    return {
      ok: false,
      stdout: err.stdout || '',
      stderr: err.stderr || err.message,
      code: err.code ?? 1,
    };
  }
});

// IPC: Interactive Terminal
ipcMain.handle('term:create', async (_event, { id, cwd }: { id: string; cwd?: string }) => {
  const existing = terminals.get(id);
  if (existing) {
    try { existing.kill(); } catch {}
    terminals.delete(id);
  }

  const isWin = process.platform === 'win32';
  const shell = isWin ? 'powershell.exe' : '/bin/bash';
  const args = isWin ? ['-NoLogo', '-NoExit', '-Command', '-'] : ['-i'];
  const proc = spawn(shell, args, {
    cwd: cwd || process.cwd(),
    env: { ...process.env, TERM: 'xterm-256color' },
  });

  terminals.set(id, proc);

  proc.stdout.on('data', (chunk: Buffer) => {
    mainWindow?.webContents.send('term:data', { id, data: chunk.toString('utf-8') });
  });
  proc.stderr.on('data', (chunk: Buffer) => {
    mainWindow?.webContents.send('term:data', { id, data: chunk.toString('utf-8') });
  });
  proc.on('exit', (code) => {
    terminals.delete(id);
    mainWindow?.webContents.send('term:exit', { id, code: code ?? 0 });
  });

  return true;
});

ipcMain.handle('term:write', async (_event, { id, data }: { id: string; data: string }) => {
  const proc = terminals.get(id);
  if (!proc) return false;
  proc.stdin.write(data);
  return true;
});

ipcMain.handle('term:kill', async (_event, id: string) => {
  const proc = terminals.get(id);
  if (proc) {
    try { proc.kill(); } catch {}
    terminals.delete(id);
  }
  return true;
});

// IPC: Select workspace folder
ipcMain.handle('dialog:selectFolder', async () => {
  if (!mainWindow) return null;
  const result = await dialog.showOpenDialog(mainWindow, {
    properties: ['openDirectory'],
  });
  return result.canceled ? null : result.filePaths[0];
});

// IPC: File operations
ipcMain.handle('fs:readFile', async (_event, filePath: string) => {
  return fs.readFile(filePath, 'utf-8');
});

ipcMain.handle('fs:writeFile', async (_event, { filePath, content }: { filePath: string; content: string }) => {
  await fs.mkdir(path.dirname(filePath), { recursive: true });
  await fs.writeFile(filePath, content, 'utf-8');
  return true;
});

ipcMain.handle('fs:delete', async (_event, targetPath: string) => {
  await fs.rm(targetPath, { recursive: true, force: true });
  return true;
});

ipcMain.handle('fs:mkdir', async (_event, dirPath: string) => {
  await fs.mkdir(dirPath, { recursive: true });
  return true;
});

ipcMain.handle('fs:listDir', async (_event, dirPath: string) => {
  const entries = await fs.readdir(dirPath, { withFileTypes: true });
  return entries
    .map((e) => ({
      name: e.name,
      path: path.join(dirPath, e.name),
      isDirectory: e.isDirectory(),
    }))
    .sort((a, b) => Number(b.isDirectory) - Number(a.isDirectory) || a.name.localeCompare(b.name));
});

interface TreeNode {
  name: string;
  path: string;
  isDirectory: boolean;
  children?: TreeNode[];
}

async function buildTree(dir: string, depth: number): Promise<TreeNode[]> {
  if (depth <= 0) return [];
  const entries = await fs.readdir(dir, { withFileTypes: true }).catch(() => []);
  const nodes: TreeNode[] = [];
  for (const entry of entries) {
    if (IGNORED_DIRS.has(entry.name)) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      nodes.push({
        name: entry.name,
        path: full,
        isDirectory: true,
        children: await buildTree(full, depth - 1),
      });
    } else {
      nodes.push({ name: entry.name, path: full, isDirectory: false });
    }
  }
  return nodes.sort((a, b) => Number(b.isDirectory) - Number(a.isDirectory) || a.name.localeCompare(b.name));
}

ipcMain.handle('fs:tree', async (_event, dirPath: string) => {
  return buildTree(dirPath, 4);
});

ipcMain.handle('fs:search', async (_event, { dirPath, query }: { dirPath: string; query: string }) => {
  const results: { file: string; line: number; text: string }[] = [];
  const needle = query.toLowerCase();
  if (!needle) return results;

  async function walk(dir: string, depth: number) {
    if (depth <= 0 || results.length >= 60) return;
    const entries = await fs.readdir(dir, { withFileTypes: true }).catch(() => []);
    for (const entry of entries) {
      if (results.length >= 60) break;
      if (IGNORED_DIRS.has(entry.name)) continue;
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        await walk(full, depth - 1);
      } else {
        const stat = await fs.stat(full).catch(() => null);
        if (!stat || stat.size > 512 * 1024) continue;
        const content = await fs.readFile(full, 'utf-8').catch(() => '');
        if (!content || content.includes('\0')) continue;
        const lines = content.split(/\r?\n/);
        for (let i = 0; i < lines.length; i++) {
          if (lines[i].toLowerCase().includes(needle)) {
            results.push({
              file: path.relative(dirPath, full),
              line: i + 1,
              text: lines[i].trim().slice(0, 160),
            });
            if (results.length >= 60) break;
          }
        }
      }
    }
  }

  await walk(dirPath, 5);
  return results;
});

// IPC: Git operations
ipcMain.handle('git:exec', async (_event, { args, cwd }: { args: string[]; cwd: string }) => {
  try {
    const escaped = args.map((a) => `"${a.replace(/"/g, '\\"')}"`).join(' ');
    const { stdout, stderr } = await execAsync(`git ${escaped}`, {
      cwd,
      maxBuffer: 1024 * 1024 * 4,
    });
    return { ok: true, stdout, stderr };
  } catch (err: any) {
    return { ok: false, stdout: err.stdout || '', stderr: err.stderr || err.message };
  }
});

// IPC: Detect installed CLI agents
ipcMain.handle('agents:detect', async () => {
  const candidates = ['agy', 'claude', 'codex', 'opencode', 'git', 'node', 'python'];
  const cmd = process.platform === 'win32' ? 'where' : 'which';
  const found: Record<string, string | null> = {};
  await Promise.all(
    candidates.map(async (name) => {
      try {
        const { stdout } = await execAsync(`${cmd} ${name}`);
        found[name] = stdout.trim().split(/\r?\n/)[0] || null;
      } catch {
        found[name] = null;
      }
    })
  );
  return found;
});
