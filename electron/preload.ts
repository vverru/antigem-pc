import { contextBridge, ipcRenderer } from 'electron';

contextBridge.exposeInMainWorld('antigem', {
  platform: process.platform,
  exec: (command: string, cwd?: string) => ipcRenderer.invoke('shell:exec', { command, cwd }),
  selectFolder: () => ipcRenderer.invoke('dialog:selectFolder'),
  readFile: (filePath: string) => ipcRenderer.invoke('fs:readFile', filePath),
  writeFile: (filePath: string, content: string) => ipcRenderer.invoke('fs:writeFile', { filePath, content }),
  listDir: (dirPath: string) => ipcRenderer.invoke('fs:listDir', dirPath),
});
