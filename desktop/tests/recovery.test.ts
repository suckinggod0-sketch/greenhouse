import { expect, test, vi } from 'vitest';
import { RecoveryController } from '../src/main/recovery';

function harness() {
  return {
    restartBackend: vi.fn().mockResolvedValue(undefined),
    broadcast: vi.fn(),
    disableMutations: vi.fn(),
    enableMutations: vi.fn(),
    logError: vi.fn()
  };
}

test('python crash restarts exactly once then enters readonly', async () => {
  const deps = harness();
  const recovery = new RecoveryController(deps);
  await recovery.backendExited(new Error('first'));
  expect(deps.restartBackend).toHaveBeenCalledOnce();
  expect(deps.broadcast).toHaveBeenCalledWith(expect.objectContaining({ state: 'interrupted' }));
  await recovery.backendExited(new Error('second'));
  expect(deps.restartBackend).toHaveBeenCalledOnce();
  expect(deps.broadcast).toHaveBeenLastCalledWith(expect.objectContaining({ state: 'readonly' }));
  expect(deps.disableMutations).toHaveBeenCalledOnce();
});

test('manual retry clears readonly only after the replacement reports ready', async () => {
  const deps = harness();
  const recovery = new RecoveryController(deps);
  await recovery.backendExited(new Error('first'));
  await recovery.backendExited(new Error('second'));
  await recovery.manualRetry();
  expect(recovery.status.state).toBe('starting');
  expect(deps.enableMutations).not.toHaveBeenCalled();
  recovery.backendReady();
  expect(recovery.status.state).toBe('ready');
  expect(deps.enableMutations).toHaveBeenCalledOnce();
});

test('a failed automatic restart reaches readonly without throwing an unhandled rejection', async () => {
  const deps = harness();
  deps.restartBackend.mockRejectedValueOnce(new Error('migration failed'));
  const recovery = new RecoveryController(deps);
  await expect(recovery.backendExited(new Error('crash'))).resolves.toBeUndefined();
  expect(recovery.status.state).toBe('readonly');
  expect(deps.logError).toHaveBeenCalled();
});
