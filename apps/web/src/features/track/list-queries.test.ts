import { describe, expect, it } from 'vitest';
import { fixtureClient } from '#/fixtures/client';
import { defaultListFilter, trackerListQueries } from './list-queries';

const baby = { id: 'b1', timezone: 'Pacific/Auckland', day_start_minutes: 0 };
const at = (iso: string) => trackerListQueries(fixtureClient, baby, 'nappy', 'all', new Date(iso));

describe('defaultListFilter', () => {
  it('opens feeds on the kind that was logged', () => {
    expect(defaultListFilter('bottle')).toBe('bottle');
    expect(defaultListFilter('breast_feed')).toBe('breast');
    expect(defaultListFilter('nappy')).toBe('all');
  });
});

describe('trackerListQueries', () => {
  it('keeps the same keys through a day, so a list loaded from the form is reused by the list page', () => {
    const before = at('2026-10-06T01:00:00Z');
    const after = at('2026-10-06T05:00:00Z');
    expect(after.list.queryKey).toEqual(before.list.queryKey);
    expect(after.recent.queryKey).toEqual(before.recent.queryKey);
  });
});
