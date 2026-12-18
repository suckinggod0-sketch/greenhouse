import { appendFileSync, existsSync, mkdirSync, realpathSync, statSync, watch } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  app,
  BrowserWindow,
  dialog,
  ipcMain,
  Notification,
  shell
} from 'electron';
import { GreenhouseWatcher } from './greenhouse-watch';
import { IpcRouter } from './ipc-routes';
import type { DesktopDependencies } from './lifecycle';
import { NodeGreenhouseBackend } from './node-backend/index';
import { resolveDesktopPaths, type DesktopPaths } from './paths';
import { resolveRendererLocation } from './renderer-location';
import { ElectronWindowManager } from './windows';
import type { GreenhouseConfig } from '../shared/contracts';

function errorDetails(value: unknown): Record<string, unknown> {
  if (value instanceof Error) return { name: value.name, message: value.message, stack: value.stack };
  return { message: String(value) };
}

export function realDependencies(): DesktopDependencies {
  let paths: DesktopPaths | undefined;
  const mainDir = dirname(fileURLToPath(import.meta.url));
  const fallbackLogDir = join(app.getPath('userData'), 'logs');
  const writeLog = (error: unknown, context: string) => {
    const logDir = paths?.logDir ?? fallbackLogDir;
    try {
      mkdirSync(logDir, { recursive: true });
      appendFileSync(join(logDir, 'electron-main.jsonl'), `${JSON.stringify({
        timestamp: new Date().toISOString(), context, ...errorDetails(error)
      })}\n`, 'utf8');
    } catch (logError) {
      console.error('Unable to write Electron main log', logError, error);
    }
  };

  const backend = new NodeGreenhouseBackend(() => {
    if (!paths) throw new Error('Backend paths were not prepared');
    return paths;
  });

  const preloadPath = join(mainDir, '..', 'preload', 'index.cjs');
  const renderer = resolveRendererLocation({
    mainDir,
    isPackaged: app.isPackaged,
    rendererUrl: process.env.ELECTRON_RENDERER_URL
  });
  const iconFile = app.isPackaged ? join(process.resourcesPath, 'greenhouse.ico') : join(app.getAppPath(), 'build', 'greenhouse.ico');
  const windows = new ElectronWindowManager({
    BrowserWindow: BrowserWindow as any,
    preloadPath,
    iconPath: existsSync(iconFile) ? iconFile : undefined,
    renderer,
    rendererGone: (kind, details, reload) => {
      writeLog(details, `${kind} renderer gone`);
      void dialog.showMessageBox({
        type: 'error',
        title: '界面已停止',
        message: `温室界面已停止（${details.reason}）。`,
        buttons: ['重新加载界面', '稍后处理'],
        defaultId: 0,
        cancelId: 1
      }).then(result => { if (result.response === 0) reload(); });
    }
  });

  const greenhouseWatcher = new GreenhouseWatcher(
    (path, options, listener) => watch(path, options, listener),
    () => windows.broadcast('greenhouse-v2:changed', null),
    error => writeLog(error, 'greenhouse watch')
  );

  const router = new IpcRouter(ipcMain, {
    backend,
    windows: {
      minimize: () => windows.minimize(),
      toggleMaximize: () => windows.toggleMaximize(),
      close: () => windows.close()
    },
    chooseFolder: async (title = '选择文件夹') => {
      const selected = await dialog.showOpenDialog({
        title,
        properties: ['openDirectory', 'createDirectory']
      });
      return selected.canceled || !selected.filePaths[0] ? null : realpathSync(selected.filePaths[0]);
    },
    choosePdf: async (title = '选择 PDF 文档') => {
      const selected = await dialog.showOpenDialog({
        title,
        properties: ['openFile'],
        filters: [{ name: 'PDF 文档', extensions: ['pdf'] }]
      });
      return selected.canceled || !selected.filePaths[0] ? null : realpathSync(selected.filePaths[0]);
    },
    chooseXmindSavePath: async (suggestedName: string) => {
      let defaultDir = app.getPath('documents');
      try {
        const cfg = await backend.request<GreenhouseConfig>('greenhouse.config.get', {});
        if (cfg?.notesDir && existsSync(cfg.notesDir)) defaultDir = cfg.notesDir;
      } catch { /* fallback to documents */ }
      const name = (suggestedName.replace(/[\\/:*?"<>|\r\n\t]+/g, ' ').trim().slice(0, 60) || '卡片') + '.xmind';
      const selected = await dialog.showSaveDialog({
        title: '导出成 XMind',
        defaultPath: join(defaultDir, name),
        filters: [{ name: 'XMind 导图', extensions: ['xmind'] }]
      });
      if (selected.canceled || !selected.filePath) return null;
      return selected.filePath.toLowerCase().endsWith('.xmind') ? selected.filePath : `${selected.filePath}.xmind`;
    },
    reportWebGLFailure: value => writeLog(value, 'renderer WebGL fallback'),
    readPdf: async path => {
      if (!path.toLowerCase().endsWith('.pdf') || statSync(path).size > 300 * 1024 * 1024) throw new Error('这份 PDF 打不开');
      return new Uint8Array(await readFile(path));
    },
    watchGreenhouse: root => greenhouseWatcher.start(root),
    showItemInFolder: path => shell.showItemInFolder(path),
    openExternal: url => shell.openExternal(url),
    openPath: path => shell.openPath(path),
    isTrustedSender: event => windows.ownsWebContents((event as { sender?: unknown } | null)?.sender)
  });

  return {
    app,
    backend,
    windows,
    ipc: router,
    async prepareBackend() {
      if (!existsSync(preloadPath)) throw new Error(`Preload build is missing: ${preloadPath}`);
      paths = resolveDesktopPaths(app);
      mkdirSync(paths.userDataDir, { recursive: true });
      mkdirSync(paths.logDir, { recursive: true });
    },
    notifyStartupRetry(error) {
      try {
        new Notification({
          title: '温室后台启动失败',
          body: `正在自动重试一次：${error.message}`,
          silent: false
        }).show();
      } catch (notificationError) {
        writeLog(notificationError, 'startup retry notification');
        dialog.showErrorBox('温室后台启动失败', `正在自动重试一次。\n${error.message}`);
      }
    },
    showStartupFatal(error) {
      dialog.showErrorBox('无法启动温室后台', `${error.message}\n日志：${paths?.logDir ?? fallbackLogDir}`);
    },
    logError: writeLog,
    shutdownTimeoutMs: 3_000
  };
}
