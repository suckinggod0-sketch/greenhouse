import { win32 } from 'node:path';

export type DesktopPaths = {
  projectRoot: string;
  userDataDir: string;
  configFile: string;
  logDir: string;
};

type PathApp = {
  isPackaged: boolean;
  getAppPath(): string;
  getPath(name: 'userData'): string;
};

export function resolveDesktopPaths(app: PathApp): DesktopPaths {
  const projectRoot = app.isPackaged ? win32.dirname(app.getAppPath()) : win32.resolve(app.getAppPath(), '..');
  const userDataDir = app.getPath('userData');
  const dataRoot = app.isPackaged ? userDataDir : projectRoot;

  const result: DesktopPaths = {
    projectRoot,
    userDataDir,
    configFile: win32.join(userDataDir, 'greenhouse-config.json'),
    logDir: win32.join(dataRoot, 'logs')
  };

  for (const value of [result.userDataDir, result.configFile, result.logDir]) {
    if (!win32.isAbsolute(value)) throw new Error(`Desktop path must be absolute: ${value}`);
  }
  return result;
}
