import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { dirname, isAbsolute, join, resolve } from 'node:path';
import { homedir } from 'node:os';
import type { GreenhouseConfig, GreenhousePreset } from '../../shared/contracts';
import { DomainError } from './errors';

export const NOTES_DIRNAME = '温室笔记';
export const VALID_PRESETS = new Set<GreenhousePreset>(['academic', 'learning', 'custom']);

export function suggestedNotesDir(): string {
  return join(homedir(), 'Documents', NOTES_DIRNAME);
}

export function defaultDataRoot(configFile?: string): string {
  return configFile ? dirname(configFile) : join(homedir(), '.greenhouse');
}

export class GreenhouseConfigStore {
  private data: Record<string, unknown>;

  constructor(
    readonly configFile?: string,
    private readonly environ: NodeJS.ProcessEnv = process.env
  ) {
    this.data = this.loadDisk();
  }

  private loadDisk(): Record<string, unknown> {
    if (!this.configFile || !existsSync(this.configFile)) return {};
    try {
      if (!statSync(this.configFile).isFile()) return {};
      const raw = JSON.parse(readFileSync(this.configFile, 'utf8'));
      return raw && typeof raw === 'object' && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {};
    } catch {
      return {};
    }
  }

  private saveDisk(): void {
    if (!this.configFile) return;
    mkdirSync(dirname(this.configFile), { recursive: true });
    writeFileSync(this.configFile, `${JSON.stringify(this.data, null, 2)}\n`, 'utf8');
  }

  private envNotesDir(): string {
    return String(this.environ.GREENHOUSE_NOTES_DIR || this.environ.FOCUS_BUTLER_GREENHOUSE_V2_ROOT || '').trim();
  }

  private envVaultDir(): string {
    return String(this.environ.GREENHOUSE_VAULT_DIR || this.environ.FOCUS_BUTLER_GREENHOUSE_VAULT || '').trim();
  }

  private envDataDir(): string {
    return String(this.environ.GREENHOUSE_DATA_DIR || this.environ.FOCUS_BUTLER_GREENHOUSE_DATA || '').trim();
  }

  resolvedPaths(): { notesDir: string; vaultDir: string; dataRoot: string } {
    const envNotes = this.envNotesDir();
    const envVault = this.envVaultDir();
    const envData = this.envDataDir();

    let notesDir: string;
    if (envNotes) notesDir = resolve(envNotes);
    else if (typeof this.data.notesDir === 'string' && this.data.notesDir.trim()) notesDir = resolve(this.data.notesDir.trim());
    else if (envVault) notesDir = join(resolve(envVault), NOTES_DIRNAME);
    else notesDir = suggestedNotesDir();

    let vaultDir: string;
    if (envVault) vaultDir = resolve(envVault);
    else if (typeof this.data.vaultDir === 'string' && this.data.vaultDir.trim()) vaultDir = resolve(this.data.vaultDir.trim());
    else vaultDir = dirname(notesDir);

    const dataRoot = envData ? resolve(envData) : defaultDataRoot(this.configFile);
    return { notesDir, vaultDir, dataRoot };
  }

  get(): GreenhouseConfig {
    const { notesDir, vaultDir, dataRoot } = this.resolvedPaths();
    const rawPreset = String(this.data.preset || 'academic') as GreenhousePreset;
    const preset: GreenhousePreset = VALID_PRESETS.has(rawPreset) ? rawPreset : 'academic';
    const envConfigured = Boolean(this.envNotesDir() || this.envVaultDir());
    const onboarded = envConfigured ? true : Boolean(this.data.onboarded);
    let notesDirExists = false;
    try {
      notesDirExists = statSync(notesDir).isDirectory();
    } catch {
      notesDirExists = false;
    }
    return {
      notesDir,
      vaultDir,
      historyDir: join(dataRoot, 'history'),
      preset,
      onboarded,
      suggestedNotesDir: suggestedNotesDir(),
      notesDirExists
    };
  }

  update(params: Record<string, unknown>): GreenhouseConfig {
    const allowed = new Set(['notesDir', 'vaultDir', 'preset', 'onboarded']);
    const unknown = Object.keys(params).filter(k => !allowed.has(k));
    if (unknown.length) throw new DomainError('INVALID_PARAMS', `Unexpected fields: ${unknown.sort().join(', ')}`);

    const next = { ...this.data };
    if ('notesDir' in params) {
      const raw = params.notesDir;
      if (typeof raw !== 'string' || !raw.trim() || !isAbsolute(raw.trim())) {
        throw new DomainError('INVALID_PARAMS', 'notesDir must be an absolute path');
      }
      next.notesDir = resolve(raw.trim());
    }
    if ('vaultDir' in params) {
      const raw = params.vaultDir;
      if (typeof raw !== 'string') throw new DomainError('INVALID_PARAMS', 'vaultDir must be a string');
      const cleaned = raw.trim();
      if (cleaned && !isAbsolute(cleaned)) throw new DomainError('INVALID_PARAMS', 'vaultDir must be an absolute path');
      next.vaultDir = cleaned ? resolve(cleaned) : '';
    }
    if ('preset' in params) {
      const preset = params.preset;
      if (typeof preset !== 'string' || !VALID_PRESETS.has(preset as GreenhousePreset)) {
        throw new DomainError('INVALID_PARAMS', `Invalid preset: ${String(preset)}`);
      }
      next.preset = preset;
    }
    if ('onboarded' in params) {
      if (typeof params.onboarded !== 'boolean') throw new DomainError('INVALID_PARAMS', 'onboarded must be boolean');
      next.onboarded = params.onboarded;
    }

    this.data = next;
    const { notesDir } = this.resolvedPaths();
    if ('notesDir' in params || this.data.onboarded) mkdirSync(notesDir, { recursive: true });
    this.saveDisk();
    return this.get();
  }
}
