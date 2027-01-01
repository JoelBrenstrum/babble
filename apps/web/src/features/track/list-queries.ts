import { eventListQuery, eventsBetweenQuery, type BabbleClient } from '@babble/api';
import { hasStrip, listTypesFor, stripKind, stripWindow, type EventType } from '@babble/domain';

export type ListFilter = 'all' | 'breast' | 'bottle';

export function defaultListFilter(eventType: EventType): ListFilter {
  if (eventType === 'bottle') return 'bottle';
  return eventType === 'breast_feed' ? 'breast' : 'all';
}

export function trackerListQueries(
  client: BabbleClient,
  baby: { id: string; timezone: string; day_start_minutes: number },
  eventType: EventType,
  filter: ListFilter,
  now: Date,
) {
  const { from, to } = stripWindow(now, baby.timezone, baby.day_start_minutes);
  return {
    list: eventListQuery(client, baby.id, listTypesFor(eventType, filter)),
    recent: { ...eventsBetweenQuery(client, baby.id, from, to), enabled: hasStrip(stripKind(eventType, filter)) },
  };
}
