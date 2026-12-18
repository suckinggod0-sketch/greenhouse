import { spawn, type ChildProcessWithoutNullStreams, type SpawnOptions } from 'node:child_process';
import { win32 } from 'node:path';
export type BackendProcessPaths = {
  pythonExe: string;
  backendEntry: string;
  configFile: string;
  logDir: string;
};

export type BackendSpawnSpec = {
  command: string;
  args: string[];
  options: SpawnOptions & { stdio: ['pipe', 'pipe', 'pipe'] };
};

export function backendSpawnSpec(paths: BackendProcessPaths): BackendSpawnSpec {
  for (const value of [paths.pythonExe, paths.backendEntry, paths.configFile, paths.logDir]) {
    if (!win32.isAbsolute(value)) throw new Error(`Backend path must be absolute: ${value}`);
  }
  const args = [
    '-u', paths.backendEntry,
    '--config-file', paths.configFile,
    '--log-dir', paths.logDir
  ];
  return {
    command: paths.pythonExe,
    args,
    options: {
      cwd: win32.dirname(paths.backendEntry),
      shell: false,
      windowsHide: true,
      stdio: ['pipe', 'pipe', 'pipe'],
      env: {
        ...process.env,
        PYTHONUTF8: '1',
        PYTHONUNBUFFERED: '1',
        PYTHONDONTWRITEBYTECODE: '1',
        GREENHOUSE_HOST_PID: String(process.pid)
      }
    }
  };
}

export function spawnBackend(paths: BackendProcessPaths): ChildProcessWithoutNullStreams {
  const spec = backendSpawnSpec(paths);
  return spawn(spec.command, spec.args, spec.options) as ChildProcessWithoutNullStreams;
}
