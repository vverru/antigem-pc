import { contextBridge, ipcRenderer } from 'electron';

contextBridge.exposeInMainWorld('antigem', {
  platform: process.platform,
  exec: (command: string, cwd?: string) => ipcRenderer.invoke('shell:exec', { command, cwd }),
  selectFolder: () => ipcRenderer.invoke('dialog:selectFolder'),
  readFile: (filePath: string) => ipcRenderer.invoke('fs:readFile', filePath),
  writeFile: (filePath: string, content: string) => ipcRenderer.invoke('fs:writeFile', { filePath, content }),
  deletePath: (targetPath: string) => ipcRenderer.invoke('fs:delete', targetPath),
  mkdir: (dirPath: string) => ipcRenderer.invoke('fs:mkdir', dirPath),
  listDir: (dirPath: string) => ipcRenderer.invoke('fs:listDir', dirPath),
  getTree: (dirPath: string) => ipcRenderer.invoke('fs:tree', dirPath),
  searchFiles: (dirPath: string, query: string) => ipcRenderer.invoke('fs:search', { dirPath, query }),
  gitExec: (args: string[], cwd: string) => ipcRenderer.invoke('git:exec', { args, cwd }),
  detectAgents: () => ipcRenderer.invoke('agents:detect'),
  termCreate: (id: string, cwd?: string) => ipcRenderer.invoke('term:create', { id, cwd }),
  termWrite: (id: string, data: string) => ipcRenderer.invoke('term:write', { id, data }),
  termKill: (id: string) => ipcRenderer.invoke('term:kill', id),
  onTermData: (cb: (payload: { id: string; data: string }) => void) => {
    const handler = (_e: any, payload: { id: string; data: string }) => cb(payload);
    ipcRenderer.on('term:data', handler);
    return () => ipcRenderer.removeListener('term:data', handler);
  },
  onTermExit: (cb: (payload: { id: string; code: number }) => void) => {
    const handler = (_e: any, payload: { id: string; code: number }) => cb(payload);
    ipcRenderer.on('term:exit', handler);
    return () => ipcRenderer.removeListener('term:exit', handler);
  },
});
