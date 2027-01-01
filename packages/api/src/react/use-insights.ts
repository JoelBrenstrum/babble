import { familyHasFeature } from '@babble/config';
import {
  bedtimePlan,
  DEFAULT_NIGHT_END_MINUTES,
  DEFAULT_NIGHT_START_MINUTES,
  dayKeyFor,
  dayWindow,
  insightsReport,
  formatTimeOfDay,
  insightsSince,
  isPlanHidden,
  mergeGapMsFrom,
  nightSettingsFrom,
  planHiddenUntil,
  predictAhead,
  predictionSince,
  type BedtimePlan,
  type InsightsReport,
  type Prediction,
} from '@babble/domain';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useMemo } from 'react';
import type { BabbleClient } from '../client';
import { babySettingsQuery, eventsBetweenQuery, eventsSinceQuery, queryKeys } from '../queries';
import { hideBedtimePlan } from '../families';
import { useAsyncAction } from './use-async-action';
import type { BabyRow, BabySettings, Family } from '../types';

export type InsightsState = { locked: true } | { locked: false; report: InsightsReport | null };

type InsightsBaby = Pick<BabyRow, 'id' | 'timezone' | 'day_start_minutes'>;
type PlanHolder = Pick<Family, 'plan'>;

function insightsScope(baby: InsightsBaby, settings: BabySettings | undefined) {
  return {
    timeZone: baby.timezone,
    dayStartMinutes: baby.day_start_minutes,
    ...(settings
      ? nightSettingsFrom(settings)
      : { nightStartMinutes: DEFAULT_NIGHT_START_MINUTES, nightEndMinutes: DEFAULT_NIGHT_END_MINUTES }),
  };
}

export function useInsights(
  client: BabbleClient,
  billingEnabled: boolean,
  baby: InsightsBaby,
  family: PlanHolder,
  now: Date,
): InsightsState {
  const enabled = familyHasFeature(billingEnabled, family.plan, 'insights');
  const settings = useQuery(babySettingsQuery(client, baby.id)).data;
  const todayKey = dayKeyFor(now.toISOString(), baby.timezone, baby.day_start_minutes);
  const scope = useMemo(() => insightsScope(baby, settings), [baby, settings]);
  const from = insightsSince(todayKey, scope);
  const to = dayWindow(todayKey, baby.timezone, baby.day_start_minutes).end.toISOString();
  const events = useQuery({ ...eventsBetweenQuery(client, baby.id, from, to), enabled }).data;
  const report = useMemo(
    () =>
      enabled && events && settings
        ? insightsReport(events, todayKey, now, { ...scope, mergeGapMs: mergeGapMsFrom(settings) })
        : null,
    [enabled, events, settings, todayKey, now, scope],
  );
  return enabled ? { locked: false, report } : { locked: true };
}

export function usePrediction(
  client: BabbleClient,
  billingEnabled: boolean,
  baby: Pick<BabyRow, 'id' | 'timezone' | 'birth_date'>,
  family: PlanHolder,
  now: Date,
): Prediction | null {
  const enabled = familyHasFeature(billingEnabled, family.plan, 'predictions');
  const events = useQuery({ ...eventsSinceQuery(client, baby.id, predictionSince(now)), enabled }).data;
  const settings = useQuery({ ...babySettingsQuery(client, baby.id), enabled }).data;
  return useMemo(
    () =>
      enabled && events
        ? predictAhead(events, now, {
            timeZone: baby.timezone,
            birthDate: baby.birth_date,
            night: settings ? nightSettingsFrom(settings) : null,
          })
        : null,
    [enabled, events, settings, now, baby.timezone, baby.birth_date],
  );
}

export function useBedtimePlan(
  client: BabbleClient,
  billingEnabled: boolean,
  baby: Pick<BabyRow, 'id' | 'timezone' | 'birth_date' | 'day_start_minutes'>,
  family: PlanHolder,
  now: Date,
  wanted = true,
): BedtimePlan | null {
  const enabled = wanted && familyHasFeature(billingEnabled, family.plan, 'predictions');
  const events = useQuery({ ...eventsSinceQuery(client, baby.id, predictionSince(now)), enabled }).data;
  const settings = useQuery({ ...babySettingsQuery(client, baby.id), enabled }).data;
  return useMemo(
    () =>
      enabled && events && settings?.bedtime_plan_enabled && !isPlanHidden(settings.bedtime_plan_hidden_until, now)
        ? bedtimePlan(
            events,
            now,
            {
              timeZone: baby.timezone,
              birthDate: baby.birth_date,
              night: nightSettingsFrom(settings),
              dayStartMinutes: baby.day_start_minutes,
            },
            settings.wind_down_minutes,
          )
        : null,
    [enabled, events, settings, now, baby.timezone, baby.birth_date, baby.day_start_minutes],
  );
}

export interface BedtimePlanHiding {
  hide: (() => Promise<boolean>) | null;
  show: (() => Promise<boolean>) | null;
  hiddenUntil: string | null;
  busy: boolean;
  error: string | null;
}

export function useBedtimePlanHiding(
  client: BabbleClient,
  billingEnabled: boolean,
  baby: Pick<BabyRow, 'id' | 'timezone'>,
  family: PlanHolder,
  plan: BedtimePlan | null,
  now: Date,
  canLog: boolean,
): BedtimePlanHiding {
  const queryClient = useQueryClient();
  const enabled = familyHasFeature(billingEnabled, family.plan, 'predictions');
  const settings = useQuery({ ...babySettingsQuery(client, baby.id), enabled }).data;
  const { run, busy, error } = useAsyncAction();
  const save = (until: string | null) =>
    run(async () => {
      await hideBedtimePlan(client, baby.id, until);
      const key = queryKeys.babySettings(baby.id);
      await queryClient.cancelQueries({ queryKey: key });
      queryClient.setQueryData<BabySettings>(
        key,
        (current) => current && { ...current, bedtime_plan_hidden_until: until },
      );
    });
  const until = settings?.bedtime_plan_hidden_until ?? null;
  const hidden = enabled && Boolean(settings?.bedtime_plan_enabled) && isPlanHidden(until, now);
  return {
    hide:
      canLog && plan && settings
        ? () => save(planHiddenUntil(plan, now, baby.timezone, settings.night_end_minutes))
        : null,
    show: canLog && hidden ? () => save(null) : null,
    hiddenUntil: hidden && until ? formatTimeOfDay(until, baby.timezone) : null,
    busy,
    error,
  };
}
