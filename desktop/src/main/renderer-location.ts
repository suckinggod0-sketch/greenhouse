import { join } from 'node:path';

export type RendererLocation =
  | { kind: 'url'; baseUrl: string }
  | { kind: 'file'; mainPath: string };

type RendererLocationOptions = {
  mainDir: string;
  isPackaged: boolean;
  rendererUrl: string | undefined;
};

function isLoopbackRendererUrl(value: string): boolean {
  try {
    const url = new URL(value);
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return false;
    if (url.username || url.password) return false;
    const hostname = url.hostname.toLowerCase();
    return hostname === 'localhost' || hostname === '127.0.0.1' || hostname === '[::1]' || hostname === '::1';
  } catch {
    return false;
  }
}

export function resolveRendererLocation(options: RendererLocationOptions): RendererLocation {
  if (!options.isPackaged && options.rendererUrl && isLoopbackRendererUrl(options.rendererUrl)) {
    return { kind: 'url', baseUrl: options.rendererUrl };
  }
  return {
    kind: 'file',
    mainPath: join(options.mainDir, '..', 'renderer', 'index.html')
  };
}
