// @vitest-environment jsdom
import { act, renderHook } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { runInOrder, useQueuedAction } from './use-queued-action';

function recorder() {
  const log: string[] = [];
  const pending = new Map<string, () => void>();
  const task = (name: string) => async () => {
    log.push(`start ${name}`);
    await new Promise<void>((resolve) => pending.set(name, resolve));
    log.push(`end ${name}`);
  };
  return { log, task, finish: (name: string) => pending.get(name)!() };
}

describe('runInOrder', () => {
  it('starts straight away when nothing is waiting', () => {
    const { log, task } = recorder();
    void runInOrder('idle', task('a'));
    expect(log).toEqual(['start a']);
  });

  it('holds a later task until the earlier one finishes', async () => {
    const { log, task, finish } = recorder();
    const first = runInOrder('same', task('a'));
    const second = runInOrder('same', task('b'));
    expect(log).toEqual(['start a']);
    finish('a');
    await first;
    await expect.poll(() => log).toEqual(['start a', 'end a', 'start b']);
    finish('b');
    await second;
  });

  it('carries on after a task fails', async () => {
    const failed = runInOrder('failing', () => Promise.reject(new Error('Nope')));
    const next = runInOrder('failing', async () => 'saved');
    await expect(failed).rejects.toThrow('Nope');
    await expect(next).resolves.toBe('saved');
  });

  it('keeps separate queues independent', () => {
    const { log, task } = recorder();
    void runInOrder('one', task('a'));
    void runInOrder('two', task('b'));
    expect(log).toEqual(['start a', 'start b']);
  });
});

describe('useQueuedAction', () => {
  it('shows the error of an earlier save even when a later one works', async () => {
    const { result } = renderHook(() => useQueuedAction('hook'));
    await act(async () => {
      const failed = result.current.run(() => Promise.reject(new Error('Nope')));
      const saved = result.current.run(async () => undefined);
      expect(await Promise.all([failed, saved])).toEqual([false, true]);
    });
    expect(result.current.error).toBeTruthy();
  });
});
