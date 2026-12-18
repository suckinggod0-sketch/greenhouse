import { EventEmitter } from 'node:events';
import { PassThrough } from 'node:stream';
import type { ChildProcessWithoutNullStreams } from 'node:child_process';
import { describe, expect, test, vi } from 'vitest';
import { BackendClient } from '../src/main/backend-client';

type FakeChild = ChildProcessWithoutNullStreams & {
  stdin: PassThrough;
  stdout: PassThrough;
  stderr: PassThrough;
  kill: ReturnType<typeof vi.fn>;
};

function fakeChild(): FakeChild {
  const child = new EventEmitter() as EventEmitter & Record<string, unknown>;
  Object.assign(child, {
    stdin: new PassThrough(),
    stdout: new PassThrough(),
    stderr: new PassThrough(),
    killed: false,
    exitCode: null,
    signalCode: null,
    kill: vi.fn(() => true)
  });
  return child as unknown as FakeChild;
}

function writeReady(child: FakeChild): void {
  child.stdout.write('{"event":"backend.ready","payload":{"protocolVersion":1}}\n');
}

describe('BackendClient', () => {
  test('waits for protocol v1 ready and parses split UTF-8 JSON lines', async () => {
    const child = fakeChild();
    const client = new BackendClient(() => child, { requestTimeoutMs: 100, readyTimeoutMs: 100 });
    const ready = client.start();
    writeReady(child);
    await ready;

    const response = client.request('navigation.select', { page: 'overview' });
    child.stdout.write(Buffer.from('{"id":1,"ok":true,"result":{"selected'));
    child.stdout.write(Buffer.from('Page":"overview","label":"\u5b66'));
    child.stdout.write(Buffer.from('\u4e60"}}\n'));

    await expect(response).resolves.toEqual({ selectedPage: 'overview', label: '学习' });
  });

  test('rejects startup visibly when the child exits before ready', async () => {
    const child = fakeChild();
    const client = new BackendClient(() => child, { readyTimeoutMs: 100 });
    const ready = client.start();
    child.emit('exit', 2, null);
    await expect(ready).rejects.toThrow('Python backend exited before ready: 2');
  });

  test('rejects all pending requests when Python exits', async () => {
    const child = fakeChild();
    const client = new BackendClient(() => child, { requestTimeoutMs: 100, readyTimeoutMs: 100 });
    const ready = client.start();
    writeReady(child);
    await ready;
    const pending = client.request('app.bootstrap', {});
    child.emit('exit', 1, null);
    await expect(pending).rejects.toThrow('Python backend exited: 1');
  });

  test('a running child process error enters the same visible recovery path as exit', async () => {
    const child = fakeChild();
    const client = new BackendClient(() => child, { requestTimeoutMs: 100, readyTimeoutMs: 100 });
    const exited = vi.fn();
    client.on('exit', exited);
    const ready = client.start();
    writeReady(child);
    await ready;
    const pending = client.request('app.bootstrap', {});
    child.emit('error', new Error('pipe broke'));
    await expect(pending).rejects.toThrow('pipe broke');
    expect(exited).toHaveBeenCalledWith(expect.objectContaining({ message: expect.stringContaining('pipe broke') }));
  });

  test('stdin EPIPE rejects pending work and enters recovery without an uncaught stream error', async () => {
    const child = fakeChild();
    const client = new BackendClient(() => child, { requestTimeoutMs: 100, readyTimeoutMs: 100 });
    const exited = vi.fn();
    client.on('exit', exited);
    const ready = client.start();
    writeReady(child);
    await ready;

    const pending = client.request('app.bootstrap', {});
    const rejection = expect(pending).rejects.toThrow('write EPIPE');
    expect(() => child.stdin.emit('error', new Error('write EPIPE'))).not.toThrow();
    await rejection;
    expect(exited).toHaveBeenCalledOnce();
    expect(exited).toHaveBeenCalledWith(expect.objectContaining({ message: 'write EPIPE' }));
    expect(client.pendingRequestCount).toBe(0);
  });

  test('times out a request and removes it from pending work', async () => {
    vi.useFakeTimers();
    const child = fakeChild();
    const client = new BackendClient(() => child, { requestTimeoutMs: 25, readyTimeoutMs: 100 });
    const ready = client.start();
    writeReady(child);
    await ready;
    const pending = client.request('app.bootstrap', {});
    const assertion = expect(pending).rejects.toThrow('Backend request timed out: app.bootstrap');
    await vi.advanceTimersByTimeAsync(26);
    await assertion;
    expect(client.pendingRequestCount).toBe(0);
    vi.useRealTimers();
  });

  test('reports malformed JSON without crashing or resolving unrelated work', async () => {
    const child = fakeChild();
    const client = new BackendClient(() => child, { requestTimeoutMs: 100, readyTimeoutMs: 100 });
    const protocolError = vi.fn();
    client.on('protocol-error', protocolError);
    const ready = client.start();
    writeReady(child);
    await ready;
    child.stdout.write('not-json\n');
    await new Promise(resolve => setImmediate(resolve));
    expect(protocolError).toHaveBeenCalledOnce();
    expect(client.isRunning).toBe(true);
  });

  test('abort kills and waits for the old child before a replacement is spawned', async () => {
    const first = fakeChild();
    const second = fakeChild();
    const spawn = vi.fn().mockReturnValueOnce(first).mockReturnValueOnce(second);
    const client = new BackendClient(spawn, { readyTimeoutMs: 100 });
    const firstReady = client.start();
    writeReady(first);
    await firstReady;

    const abort = client.abort();
    expect(first.kill).toHaveBeenCalledOnce();
    expect(spawn).toHaveBeenCalledOnce();
    first.emit('exit', null, 'SIGTERM');
    await abort;

    const secondReady = client.start();
    expect(spawn).toHaveBeenCalledTimes(2);
    writeReady(second);
    await secondReady;
  });

  test('abort timeout keeps an unconfirmed old child tracked and prevents a replacement spawn', async () => {
    const child = fakeChild();
    const spawn = vi.fn(() => child);
    const client = new BackendClient(spawn, { readyTimeoutMs: 100, abortTimeoutMs: 10 });
    const ready = client.start();
    writeReady(child);
    await ready;

    await expect(client.abort()).rejects.toThrow('Python backend exit timed out');
    expect(child.kill).toHaveBeenCalledOnce();
    expect(client.isRunning).toBe(true);
    await client.start();
    expect(spawn).toHaveBeenCalledOnce();
  });

  test('shutdown is idempotent and sends app.shutdown once', async () => {
    const child = fakeChild();
    const writes: string[] = [];
    child.stdin.on('data', chunk => writes.push(String(chunk)));
    const client = new BackendClient(() => child, { requestTimeoutMs: 100, readyTimeoutMs: 100 });
    const ready = client.start();
    writeReady(child);
    await ready;

    const first = client.shutdown();
    const second = client.shutdown();
    expect(first).toBe(second);
    await new Promise(resolve => setImmediate(resolve));
    child.stdout.write('{"id":1,"ok":true,"result":{}}\n');
    child.emit('exit', 0, null);
    await Promise.all([first, second]);

    const messages = writes.flatMap(value => value.trim().split('\n')).map(value => JSON.parse(value));
    expect(messages).toEqual([{ id: 1, method: 'app.shutdown', params: {} }]);
  });
});
