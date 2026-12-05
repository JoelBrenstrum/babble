import { emptyDraft } from '@babble/domain';
import { describe, expect, it, vi } from 'vitest';
import { clock } from './clock';
import {
  deleteEvent,
  draftToPayload,
  endAlert,
  saveAlertDetails,
  EVENT_SELECT,
  latestEvents,
  listEvents,
  listEventsBetween,
  listFoodsBefore,
  mergeSessions,
  reopenSession,
  rowToEvent,
  endSession,
  saveEvent,
  savePumpAmounts,
  saveSleepDetails,
  setSwitchTime,
  startSession,
  subscribeToBabyEvents,
  resubscribeDelayMs,
  RESUBSCRIBE_MAX_MS,
  switchSide,
  type EventRow,
} from './events';
import { fakeClient } from './test-utils';

const NOW = new Date('2026-10-06T10:00:00Z');

function row(overrides: Partial<EventRow>): EventRow {
  return {
    id: 'event-1',
    baby_id: 'baby-1',
    type: 'nappy',
    started_at: '2026-10-06T09:00:00Z',
    ended_at: '2026-10-06T09:00:00Z',
    notes: null,
    created_by: 'user-1',
    created_device: null,
    ended_by: null,
    ended_device: null,
    end_recorded_at: null,
    source: 'manual',
    source_ref: null,
    created_at: '2026-10-06T09:00:00Z',
    updated_at: '2026-10-06T09:00:00Z',
    deleted_at: null,
    sleep: null,
    alert: null,
    bottle: null,
    solids: null,
    nappy: null,
    pump: null,
    growth: null,
    custom: null,
    session: null,
    segments: [],
    ...overrides,
  };
}

describe('rowToEvent', () => {
  it('maps a breastfeed with sorted segments and session state', () => {
    const event = rowToEvent(
      row({
        type: 'breast_feed',
        ended_at: null,
        session: { event_id: 'event-1', state: 'running' },
        segments: [
          { id: 's2', event_id: 'event-1', side: 'right', started_at: '2026-10-06T09:12:00Z', ended_at: null },
          {
            id: 's1',
            event_id: 'event-1',
            side: 'left',
            started_at: '2026-10-06T09:00:00Z',
            ended_at: '2026-10-06T09:10:00Z',
          },
        ],
      }),
    );
    expect(event).toMatchObject({
      type: 'breast_feed',
      sessionState: 'running',
      endedAt: null,
      segments: [
        { side: 'left', startedAt: '2026-10-06T09:00:00Z', endedAt: '2026-10-06T09:10:00Z' },
        { side: 'right', startedAt: '2026-10-06T09:12:00Z', endedAt: null },
      ],
    });
  });

  it('maps who ended an entry and when they pressed stop', () => {
    const event = rowToEvent(
      row({ type: 'sleep', ended_by: 'user-2', ended_device: 'Chair', end_recorded_at: '2026-10-06T09:30:00Z' }),
    );
    expect(event).toMatchObject({ endedBy: 'user-2', endedDevice: 'Chair', endRecordedAt: '2026-10-06T09:30:00Z' });
  });

  it('maps a paused nap into stretches of sleep without sides', () => {
    const event = rowToEvent(
      row({
        type: 'sleep',
        ended_at: null,
        session: { event_id: 'event-1', state: 'paused' },
        segments: [
          {
            id: 's1',
            event_id: 'event-1',
            side: null,
            started_at: '2026-10-06T09:00:00Z',
            ended_at: '2026-10-06T09:40:00Z',
          },
        ],
      }),
    );
    expect(event).toMatchObject({
      type: 'sleep',
      sessionState: 'paused',
      segments: [{ startedAt: '2026-10-06T09:00:00Z', endedAt: '2026-10-06T09:40:00Z' }],
    });
  });

  it('maps nappy details', () => {
    const event = rowToEvent(
      row({
        nappy: {
          event_id: 'event-1',
          wet: true,
          dirty: true,
          wet_size: 'medium',
          poo_size: 'large',
          poo_colours: ['mustard', 'green'],
          poo_textures: ['seedy'],
          rash: true,
        },
      }),
    );
    expect(event.type === 'nappy' && event.details).toEqual({
      wet: true,
      dirty: true,
      wetSize: 'medium',
      pooSize: 'large',
      pooColours: ['mustard', 'green'],
      pooTextures: ['seedy'],
      rash: true,
    });
  });

  it('maps solids details', () => {
    const event = rowToEvent(
      row({
        type: 'solids',
        solids: { event_id: 'event-1', foods: ['Avocado', 'Pear'], amount: 'lots', reaction: 'liked' },
      }),
    );
    expect(event.type === 'solids' && event.details).toEqual({
      foods: ['Avocado', 'Pear'],
      amount: 'lots',
      reaction: 'liked',
    });
  });

  it('fills defaults when a detail row is missing', () => {
    const event = rowToEvent(row({ type: 'growth' }));
    expect(event.type === 'growth' && event.details).toEqual({
      weightG: null,
      lengthMm: null,
      headCircumferenceMm: null,
    });
  });

  it('maps a custom amount', () => {
    const event = rowToEvent(
      row({
        type: 'custom',
        custom: { event_id: 'event-1', title: 'Drops', description: '', kind: 'amount', amount: 2, unit: 'drops' },
      }),
    );
    expect(event.type === 'custom' && event.details).toEqual({
      title: 'Drops',
      description: '',
      kind: 'amount',
      amount: 2,
      unit: 'drops',
    });
    const fallback = rowToEvent(row({ type: 'custom' }));
    expect(fallback.type === 'custom' && fallback.details).toMatchObject({ kind: 'note', amount: null, unit: null });
  });

  it('round-trips every draft type through the payload', () => {
    for (const type of ['sleep', 'breast_feed', 'bottle', 'solids', 'nappy', 'pump', 'growth', 'custom'] as const) {
      const payload = draftToPayload(emptyDraft(type, NOW), { babyId: 'baby-1' });
      expect(payload).toMatchObject({ baby_id: 'baby-1', type, started_at: NOW.toISOString() });
      expect(payload).not.toHaveProperty('id');
    }
  });
});

describe('draftToPayload', () => {
  it('converts details and segments to snake case', () => {
    const draft = {
      ...emptyDraft('pump', NOW),
      segments: [{ side: 'left' as const, startedAt: '2026-10-06T09:00:00Z', endedAt: '2026-10-06T09:10:00Z' }],
      details: { leftMl: 60, rightMl: 50, totalMl: null },
    };
    expect(draftToPayload(draft, { babyId: 'baby-1', id: 'event-9' })).toEqual({
      id: 'event-9',
      baby_id: 'baby-1',
      type: 'pump',
      started_at: NOW.toISOString(),
      ended_at: NOW.toISOString(),
      notes: null,
      segments: [{ side: 'left', started_at: '2026-10-06T09:00:00Z', ended_at: '2026-10-06T09:10:00Z' }],
      details: { left_ml: 60, right_ml: 50, total_ml: null },
    });
  });

  it('sends the kind, amount and unit of a custom entry', () => {
    const empty = emptyDraft('custom', NOW);
    const draft = {
      ...empty,
      details: { ...empty.details, title: 'Drops', kind: 'amount' as const, amount: 2, unit: 'drops' },
    };
    expect(draftToPayload(draft, { babyId: 'baby-1' })).toHaveProperty('details', {
      title: 'Drops',
      description: '',
      kind: 'amount',
      amount: 2,
      unit: 'drops',
    });
  });

  it('sends solids foods, amount and reaction', () => {
    const draft = {
      ...emptyDraft('solids', NOW),
      details: { foods: ['Egg'], amount: 'taste' as const, reaction: null },
    };
    expect(draftToPayload(draft, { babyId: 'baby-1' })).toMatchObject({
      type: 'solids',
      details: { foods: ['Egg'], amount: 'taste', reaction: null },
    });
  });

  it('includes the import source when given', () => {
    expect(
      draftToPayload(emptyDraft('nappy', NOW), { babyId: 'b', source: 'huckleberry_csv', sourceRef: 'abc-0' }),
    ).toMatchObject({ source: 'huckleberry_csv', source_ref: 'abc-0' });
  });
});

describe('event requests', () => {
  it('sends only the sleep fields that changed', async () => {
    const { client, requests } = fakeClient(() => ({ status: 204, body: null }));
    await saveSleepDetails(client, 'sleep-1', { locations: ['cot'], fallAsleep: null });
    expect(requests[0]!.url.pathname).toBe('/rest/v1/rpc/save_sleep_details');
    expect(requests[0]!.body).toEqual({
      target_event_id: 'sleep-1',
      changes: { locations: ['cot'], fall_asleep: null },
    });
    await saveSleepDetails(client, 'sleep-1', { notes: 'Went down easily' });
    expect(requests[1]!.body).toEqual({ target_event_id: 'sleep-1', changes: { notes: 'Went down easily' } });
  });

  it('maps alert time with its activities and what ended it', () => {
    const event = rowToEvent(
      row({
        type: 'alert',
        ended_at: '2026-10-06T09:40:00Z',
        alert: { event_id: 'event-1', activities: ['tummy_time'], ended_by: 'tired' },
      }),
    );
    expect(event).toMatchObject({ type: 'alert', details: { activities: ['tummy_time'], endedBy: 'tired' } });
    expect(rowToEvent(row({ type: 'alert' }))).toMatchObject({ details: { activities: [], endedBy: null } });
  });

  it('saves alert time and its activities', async () => {
    const draft = { ...emptyDraft('alert', NOW), details: { activities: ['reading' as const], endedBy: null } };
    expect(draftToPayload(draft, { babyId: 'baby-1' })).toMatchObject({
      details: { activities: ['reading'], ended_by: null },
    });
    const { client, requests } = fakeClient(() => ({ status: 204, body: null }));
    await saveAlertDetails(client, 'alert-1', { activities: ['bath'] });
    expect(requests[0]!.url.pathname).toBe('/rest/v1/rpc/save_alert_details');
    expect(requests[0]!.body).toEqual({ target_event_id: 'alert-1', changes: { activities: ['bath'] } });
  });

  it('ends alert time with what ended it and returns the nap it started', async () => {
    const { client, requests } = fakeClient(() => ({ body: 'nap-1' }));
    await expect(endAlert(client, 'alert-1', 'asleep', '2026-10-06T09:30:00Z')).resolves.toBe('nap-1');
    expect(requests[0]!.url.pathname).toBe('/rest/v1/rpc/end_alert');
    expect(requests[0]!.body).toEqual({
      target_event_id: 'alert-1',
      reason: 'asleep',
      end_at: '2026-10-06T09:30:00Z',
    });
  });

  it('resolves to null when ending alert time starts no nap', async () => {
    const { client, requests } = fakeClient(() => ({ body: null }));
    await expect(endAlert(client, 'alert-1', null)).resolves.toBeNull();
    expect(requests[0]!.body).toEqual({ target_event_id: 'alert-1' });
  });

  it('sends only the pump sides that changed', async () => {
    const { client, requests } = fakeClient(() => ({ status: 204, body: null }));
    await savePumpAmounts(client, 'pump-1', { leftMl: 40 });
    expect(requests[0]!.url.pathname).toBe('/rest/v1/rpc/save_pump_amounts');
    expect(requests[0]!.body).toEqual({ target_event_id: 'pump-1', changes: { left_ml: 40 } });
    await savePumpAmounts(client, 'pump-1', { rightMl: null });
    expect(requests[1]!.body).toEqual({ target_event_id: 'pump-1', changes: { right_ml: null } });
  });

  it('lists events newest first, filtered by type, excluding deleted', async () => {
    const { client, requests } = fakeClient(() => ({ body: [] }));
    await listEvents(client, 'baby-1', { types: ['bottle', 'breast_feed'], limit: 20 });
    const params = requests[0]!.url.searchParams;
    expect(requests[0]!.url.pathname).toBe('/rest/v1/events');
    expect(params.get('select')).toBe(EVENT_SELECT.replaceAll(' ', ''));
    expect(params.get('baby_id')).toBe('eq.baby-1');
    expect(params.get('deleted_at')).toBe('is.null');
    expect(params.get('type')).toBe('in.(bottle,breast_feed)');
    expect(params.get('order')).toBe('started_at.desc,id.desc');
    expect(params.get('limit')).toBe('20');
  });

  it('reads a time range server-side, keeping sessions that overlap its start', async () => {
    const { client, requests } = fakeClient(() => ({ body: [] }));
    await listEventsBetween(client, 'baby-1', '2026-10-06T00:00:00.000Z', '2026-10-07T00:00:00.000Z');
    const params = requests[0]!.url.searchParams;
    expect(params.getAll('started_at')).toEqual(['lt.2026-10-07T00:00:00.000Z']);
    expect(params.getAll('or')).toEqual([
      '(started_at.gte.2026-10-06T00:00:00.000Z,ended_at.gte.2026-10-06T00:00:00.000Z,and(ended_at.is.null,type.in.(sleep,alert,breast_feed,pump)))',
    ]);
    expect(params.get('limit')).toBe('1000');
  });

  it('pages through ranges longer than one request with a keyset cursor', async () => {
    let call = 0;
    const { client, requests } = fakeClient(() => ({
      body:
        call++ === 0
          ? Array.from({ length: 1000 }, (_, index) =>
              row({ id: `event-${index}`, started_at: '2026-10-06T08:00:00.123456+00:00' }),
            )
          : [row({})],
    }));
    const events = await listEventsBetween(client, 'baby-1', '2026-01-01T00:00:00.000Z', '2026-10-07T00:00:00.000Z');
    expect(events).toHaveLength(1001);
    expect(requests.map((request) => request.url.searchParams.get('offset'))).toEqual(['0', '0']);
    expect(requests[0]!.url.searchParams.getAll('or')).toHaveLength(1);
    expect(requests[1]!.url.searchParams.getAll('or')[1]).toBe(
      '(started_at.lt.2026-10-06T08:00:00.123456+00:00,and(started_at.eq.2026-10-06T08:00:00.123456+00:00,id.lt.event-999))',
    );
  });

  it('reads the latest events through the RPC with embedded details', async () => {
    const { client, requests } = fakeClient(() => ({ body: [row({})] }));
    const events = await latestEvents(client, 'baby-1');
    expect(requests[0]!.url.pathname).toBe('/rest/v1/rpc/latest_events');
    expect(requests[0]!.body).toEqual({ target_baby_id: 'baby-1' });
    expect(events).toHaveLength(1);
  });

  it('saves through save_event', async () => {
    const { client, requests } = fakeClient(() => ({ body: 'event-1' }));
    expect(await saveEvent(client, 'baby-1', emptyDraft('nappy', NOW))).toBe('event-1');
    expect(requests[0]!.url.pathname).toBe('/rest/v1/rpc/save_event');
    expect(requests[0]!.body).toMatchObject({ event: { baby_id: 'baby-1', type: 'nappy' } });
  });

  it('starts and switches sessions', async () => {
    const { client, requests } = fakeClient(() => ({ body: 'event-1' }));
    await startSession(client, 'baby-1', 'breast_feed', 'right');
    await switchSide(client, 'event-1', 'left');
    expect(requests.map((r) => [r.url.pathname, r.body])).toEqual([
      ['/rest/v1/rpc/start_session', { target_baby_id: 'baby-1', session_type: 'breast_feed', start_side: 'right' }],
      ['/rest/v1/rpc/switch_side', { target_event_id: 'event-1', new_side: 'left' }],
    ]);
  });

  it('ends a session at a chosen time and resumes a feed or a sleep', async () => {
    const { client, requests } = fakeClient(() => ({ status: 204, body: null }));
    await endSession(client, 'nap-1', '2026-10-06T09:00:00Z');
    await reopenSession(client, { type: 'breast_feed', eventId: 'feed-1' });
    await reopenSession(client, { type: 'breast_feed', eventId: 'feed-1', side: 'right' });
    await reopenSession(client, { type: 'sleep', eventId: 'nap-1' });
    expect(requests.map((r) => [r.url.pathname, r.body])).toEqual([
      ['/rest/v1/rpc/end_session', { target_event_id: 'nap-1', end_at: '2026-10-06T09:00:00Z' }],
      ['/rest/v1/rpc/resume_feed', { target_event_id: 'feed-1' }],
      ['/rest/v1/rpc/resume_feed', { target_event_id: 'feed-1', resume_side: 'right' }],
      ['/rest/v1/rpc/resume_sleep', { target_event_id: 'nap-1' }],
    ]);
  });

  it('merges a feed or a sleep into the one before it', async () => {
    const { client, requests } = fakeClient(() => ({ status: 204, body: null }));
    await mergeSessions(client, { type: 'breast_feed', earlierId: 'feed-1', laterId: 'feed-2' });
    await mergeSessions(client, { type: 'sleep', earlierId: 'nap-1', laterId: 'nap-2' });
    expect(requests.map((r) => [r.url.pathname, r.body])).toEqual([
      ['/rest/v1/rpc/merge_feeds', { earlier_id: 'feed-1', later_id: 'feed-2' }],
      ['/rest/v1/rpc/merge_sleeps', { earlier_id: 'nap-1', later_id: 'nap-2' }],
    ]);
  });

  it('moves a switch earlier', async () => {
    const { client, requests } = fakeClient(() => ({ status: 204, body: null }));
    await setSwitchTime(client, 'feed-1', '2026-10-06T09:05:00Z');
    expect(requests.map((r) => [r.url.pathname, r.body])).toEqual([
      ['/rest/v1/rpc/set_switch_time', { target_event_id: 'feed-1', switch_at: '2026-10-06T09:05:00Z' }],
    ]);
  });

  it('soft deletes by setting deleted_at', async () => {
    const { client, requests } = fakeClient(() => ({ status: 204, body: null }));
    await deleteEvent(client, 'event-1');
    expect(requests[0]!.method).toBe('PATCH');
    expect(requests[0]!.url.searchParams.get('id')).toBe('eq.event-1');
    expect(requests[0]!.body).toHaveProperty('deleted_at');
  });

  it('stamps deletion with the server-corrected clock', async () => {
    clock.setOffset(60_000);
    vi.useFakeTimers({ now: new Date('2026-10-06T10:00:00Z'), toFake: ['Date'] });
    const { client, requests } = fakeClient(() => ({ status: 204, body: null }));
    await deleteEvent(client, 'event-1');
    clock.setOffset(0);
    vi.useRealTimers();
    expect(requests[0]!.body).toEqual({ deleted_at: '2026-10-06T10:01:00.000Z' });
  });
});

describe('listFoodsBefore', () => {
  it('lists each food once from solids logged before a time', async () => {
    const { client, requests } = fakeClient(() => ({
      body: [{ solids: { foods: ['Pear', 'Apple'] } }, { solids: { foods: ['pear', 'Rice'] } }, { solids: null }],
    }));
    await expect(listFoodsBefore(client, 'baby-1', '2026-10-06T00:00:00Z')).resolves.toEqual([
      'Pear',
      'Apple',
      'pear',
      'Rice',
    ]);
    const params = requests[0]!.url.searchParams;
    expect(params.get('type')).toBe('eq.solids');
    expect(params.get('deleted_at')).toBe('is.null');
    expect(params.get('started_at')).toBe('lt.2026-10-06T00:00:00Z');
  });
});

describe('resubscribeDelayMs', () => {
  it('backs off exponentially up to a cap', () => {
    expect(resubscribeDelayMs(0)).toBe(1_000);
    expect(resubscribeDelayMs(1)).toBe(2_000);
    expect(resubscribeDelayMs(3)).toBe(8_000);
    expect(resubscribeDelayMs(20)).toBe(RESUBSCRIBE_MAX_MS);
  });
});

describe('subscribeToBabyEvents', () => {
  function fakeChannelClient() {
    const callbacks: ((status: string) => void)[] = [];
    const names: string[] = [];
    let removed = 0;
    const client = {
      channel: (name: string) => {
        names.push(name);
        const channel = {
          on: () => channel,
          subscribe: (callback: (status: string) => void) => {
            callbacks.push(callback);
            return channel;
          },
        };
        return channel;
      },
      removeChannel: async () => {
        removed += 1;
        return 'ok';
      },
    } as unknown as Parameters<typeof subscribeToBabyEvents>[0];
    return {
      client,
      names,
      get removed() {
        return removed;
      },
      emit: (value: string) => callbacks.at(-1)?.(value),
      emitTo: (index: number, value: string) => callbacks[index]?.(value),
    };
  }

  it('stays quiet while the channel is healthy', () => {
    const { client, emit } = fakeChannelClient();
    const onChange = vi.fn();
    subscribeToBabyEvents(client, 'baby-1', onChange);
    emit('SUBSCRIBED');
    expect(onChange).not.toHaveBeenCalled();
  });

  it('refreshes, resubscribes on a fresh channel and catches up once it is back', () => {
    vi.useFakeTimers();
    const fake = fakeChannelClient();
    const { client, names, emit } = fake;
    const onChange = vi.fn();
    subscribeToBabyEvents(client, 'baby-1', onChange);
    emit('SUBSCRIBED');
    emit('CLOSED');
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(fake.removed).toBe(1);
    expect(names).toHaveLength(1);
    vi.advanceTimersByTime(resubscribeDelayMs(0));
    expect(names).toHaveLength(2);
    emit('SUBSCRIBED');
    expect(onChange).toHaveBeenCalledTimes(2);
    emit('SUBSCRIBED');
    expect(onChange).toHaveBeenCalledTimes(2);
    vi.useRealTimers();
  });

  it('ignores statuses from a channel it has already replaced', () => {
    vi.useFakeTimers();
    const { client, emitTo } = fakeChannelClient();
    const onChange = vi.fn();
    subscribeToBabyEvents(client, 'baby-1', onChange);
    emitTo(0, 'CHANNEL_ERROR');
    emitTo(0, 'TIMED_OUT');
    expect(onChange).toHaveBeenCalledTimes(1);
    vi.useRealTimers();
  });

  it('stops retrying after unsubscribing', () => {
    vi.useFakeTimers();
    const { client, names, emit } = fakeChannelClient();
    const onChange = vi.fn();
    const stop = subscribeToBabyEvents(client, 'baby-1', onChange);
    emit('CHANNEL_ERROR');
    stop();
    vi.advanceTimersByTime(RESUBSCRIBE_MAX_MS);
    expect(names).toHaveLength(1);
    emit('CLOSED');
    expect(onChange).toHaveBeenCalledTimes(1);
    vi.useRealTimers();
  });

  it('names each channel uniquely', () => {
    const { client, names } = fakeChannelClient();
    subscribeToBabyEvents(client, 'baby-1', vi.fn());
    subscribeToBabyEvents(client, 'baby-1', vi.fn());
    expect(new Set(names).size).toBe(2);
  });
});

describe('nap stretches in the payload', () => {
  it('sends stretches fitted to an edited start and end', () => {
    const nap = {
      ...emptyDraft('sleep', NOW),
      startedAt: '2026-10-06T08:50:00Z',
      endedAt: '2026-10-06T09:30:00Z',
      segments: [
        { startedAt: '2026-10-06T09:00:00Z', endedAt: '2026-10-06T09:10:00Z' },
        { startedAt: '2026-10-06T09:20:00Z', endedAt: '2026-10-06T09:40:00Z' },
      ],
    };
    expect(draftToPayload(nap, { babyId: 'b' })).toHaveProperty('segments', [
      { side: null, started_at: '2026-10-06T08:50:00Z', ended_at: '2026-10-06T09:10:00Z' },
      { side: null, started_at: '2026-10-06T09:20:00Z', ended_at: '2026-10-06T09:30:00Z' },
    ]);
  });

  it('clears the saved stretches of a finished nap edited down to one stretch', () => {
    const nap = { ...emptyDraft('sleep', NOW), startedAt: '2026-10-06T08:50:00Z', endedAt: '2026-10-06T09:30:00Z' };
    expect(draftToPayload(nap, { babyId: 'b' })).toHaveProperty('segments', []);
  });

  it('leaves the saved stretches of a running nap alone when it has none to send', () => {
    const nap = { ...emptyDraft('sleep', NOW), startedAt: '2026-10-06T08:50:00Z', endedAt: null };
    expect(draftToPayload(nap, { babyId: 'b' })).not.toHaveProperty('segments');
  });
});
