import { useCallback } from 'react';
import { useAsyncAction, type AsyncAction } from './use-async-action';

const lastInQueue = new Map<string, Promise<unknown>>();

export function runInOrder<T>(queue: string, task: () => Promise<T>): Promise<T> {
  const previous = lastInQueue.get(queue);
  const result = previous ? previous.then(task) : task();
  const settled: Promise<unknown> = result
    .catch(() => undefined)
    .then(() => {
      if (lastInQueue.get(queue) === settled) lastInQueue.delete(queue);
    });
  lastInQueue.set(queue, settled);
  return result;
}

export function useQueuedAction(queue: string): Pick<AsyncAction, 'run' | 'error'> {
  const { run, error } = useAsyncAction();
  return {
    run: useCallback((task) => run(() => runInOrder(queue, task)), [run, queue]),
    error,
  };
}
