import { afterEach, describe, expect, it, vi } from 'vitest';
import { newEventId } from './event-id';

const UUID_V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

afterEach(() => vi.unstubAllGlobals());

describe('newEventId', () => {
  it('makes a different valid id each time', () => {
    const ids = Array.from({ length: 50 }, () => newEventId());
    expect(new Set(ids).size).toBe(50);
    for (const id of ids) expect(id).toMatch(UUID_V4);
  });

  it('still makes valid ids without crypto', () => {
    vi.stubGlobal('crypto', undefined);
    expect(newEventId()).toMatch(UUID_V4);
    expect(newEventId(() => 0)).toBe('00000000-0000-4000-8000-000000000000');
    expect(newEventId(() => 0.999)).toBe('ffffffff-ffff-4fff-bfff-ffffffffffff');
  });
});
