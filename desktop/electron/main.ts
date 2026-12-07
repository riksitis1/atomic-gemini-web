import fs from 'node:fs/promises';
import path from 'node:path';
import { app, BrowserWindow, dialog, ipcMain, Menu, shell } from 'electron';
import { AgentRunner, type AgentSettings, type ChatTurnInput } from './agent';
import { McpManager, type McpServerConfig } from './mcp';

let mainWindow: BrowserWindow | null = null;
let mcpManager: McpManager;
const agentRunner = new AgentRunner();

function getDefaultSettings(): AgentSettings {
  return {
    accessMode: 'restricted',
    endpointKind: 'render',
    renderUrl: 'https://atomic-gemini-web.onrender.com',
    customUrl: '',
    customModel: '',
    apiKey: '',
    thinkingEffort: 'medium',
    workspaceDir: app.getPath('home')
  };
}

function getSettingsPath(): string {
  return path.join(app.getPath('userData'), 'settings.json');
}

async function loadSettings(): Promise<AgentSettings> {
  const defaults = getDefaultSettings();
  try {
    const raw = await fs.readFile(getSettingsPath(), 'utf8');
    const parsed = JSON.parse(raw) as Partial<AgentSettings>;
    return { ...defaults, ...parsed };
  } catch {
    return defaults;
  }
}

async function saveSettings(next: AgentSettings): Promise<AgentSettings> {
  await fs.mkdir(app.getPath('userData'), { recursive: true });
  await fs.writeFile(getSettingsPath(), JSON.stringify(next, null, 2), 'utf8');
  return next;
}

function createWindow(): void {
  const iconPath = path.join(__dirname, '../../build/icon.png');
  Menu.setApplicationMenu(null);

  mainWindow = new BrowserWindow({
    width: 1280,
    height: 820,
    minWidth: 920,
    minHeight: 600,
    backgroundColor: '#0b0d12',
    icon: iconPath,
    title: 'Forge Code',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false
    }
  });

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    void shell.openExternal(url);
    return { action: 'deny' };
  });

  if (process.env.VITE_DEV_SERVER_URL) {
    void mainWindow.loadURL(process.env.VITE_DEV_SERVER_URL);
  } else {
    void mainWindow.loadFile(path.join(__dirname, '../renderer/index.html'));
  }
}

app.whenReady().then(async () => {
  mcpManager = new McpManager(app.getPath('userData'));
  await mcpManager.init();

  ipcMain.handle('settings:get', () => loadSettings());
  ipcMain.handle('settings:save', (_e, next: AgentSettings) => saveSettings(next));

  ipcMain.handle('workspace:pick', async () => {
    if (!mainWindow) return null;
    const res = await dialog.showOpenDialog(mainWindow, {
      properties: ['openDirectory']
    });
    if (res.canceled || res.filePaths.length === 0) return null;
    return res.filePaths[0];
  });

  ipcMain.handle('workspace:list', async (_e, dirPath: string) => {
    const entries = await fs.readdir(dirPath, { withFileTypes: true }).catch(() => []);
    return entries
      .filter((e) => e.name !== 'node_modules' && e.name !== '.git' && e.name !== 'dist')
      .sort((a, b) => Number(b.isDirectory()) - Number(a.isDirectory()) || a.name.localeCompare(b.name))
      .slice(0, 150)
      .map((e) => ({
        name: e.name,
        path: path.join(dirPath, e.name),
        isDirectory: e.isDirectory()
      }));
  });

  ipcMain.handle('workspace:read', async (_e, filePath: string) => {
    const stat = await fs.stat(filePath);
    if (stat.size > 512_000) {
      return '// File too large to preview (>512 KB)';
    }
    return await fs.readFile(filePath, 'utf8');
  });

  ipcMain.handle('mcp:list', () => ({
    configs: mcpManager.getConfigs(),
    statuses: mcpManager.getStatuses()
  }));

  ipcMain.handle('mcp:save', async (_e, cfg: McpServerConfig) => {
    const statuses = await mcpManager.saveServer(cfg);
    return { configs: mcpManager.getConfigs(), statuses };
  });

  ipcMain.handle('mcp:remove', async (_e, id: string) => {
    const statuses = await mcpManager.removeServer(id);
    return { configs: mcpManager.getConfigs(), statuses };
  });

  ipcMain.handle('mcp:reconnect', async (_e, id: string) => {
    const statuses = await mcpManager.reconnectServer(id);
    return { configs: mcpManager.getConfigs(), statuses };
  });

  ipcMain.handle(
    'agent:run',
    async (_e, payload: { history: ChatTurnInput[]; settings: AgentSettings }) => {
      await agentRunner.run(payload.history, payload.settings, mcpManager, (ev) => {
        mainWindow?.webContents.send('agent:event', ev);
      });
    }
  );

  ipcMain.handle('agent:stop', () => {
    agentRunner.stop();
  });

  ipcMain.handle(
    'agent:approve',
    (_e, payload: { id: string; approved: boolean }) => {
      agentRunner.resolveApproval(payload.id, payload.approved);
    }
  );

  createWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindow();
    }
  });
});

app.on('window-all-closed', async () => {
  agentRunner.stop();
  await mcpManager?.shutdown();
  if (process.platform !== 'darwin') {
    app.quit();
  }
});
