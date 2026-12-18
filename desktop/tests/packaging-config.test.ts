import { existsSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { expect, test } from 'vitest';

test('packaging builds standalone pure-Node Greenhouse without Python or Focus Butler legacy modules', () => {
  const configPath = resolve('electron-builder.yml');
  const config = readFileSync(configPath, 'utf8');
  expect(config).toContain('appId: local.greenhouse.desktop');
  expect(config).toContain('productName: 温室');
  expect(config).toContain('icon: build/greenhouse.ico');
  expect(config).toContain('THIRD_PARTY_NOTICES.md');
  expect(config).toContain('build/greenhouse.ico');
  expect(config).toContain('target: nsis');

  for (const unwanted of ['python', '.py', 'focus_butler', '本地学习管家']) {
    expect(config.toLowerCase()).not.toContain(unwanted.toLowerCase());
  }

  const fromPaths = [...config.matchAll(/^\s+- from: (.+)$/gm)].map(match => match[1]!);
  expect(fromPaths.length).toBeGreaterThan(0);
  for (const from of fromPaths) {
    const source = resolve(dirname(configPath), from);
    expect(existsSync(source), `${from} must exist for electron-builder`).toBe(true);
  }
});
