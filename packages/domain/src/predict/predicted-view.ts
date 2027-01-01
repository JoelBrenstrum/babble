import { formatDuration } from '../format/duration';
import type { StatusText } from '../format/status-text';
import { formatTimeOfDay } from '../time/local-time';
import type { TimelineTip } from '../timeline/item-label';
import { fractionOf, type TimeWindow } from '../time/windows';
import type { BabyEvent } from '../events/types';
import { ageInMonths } from '../growth/growth';
import { predictDayStatus, type PredictedBlock, type PredictedKind, type PredictedWindow } from './predict-day';
import { wakeWindowText, type WakeWindow } from './wake-window';
import { DAY_MS, HOUR_MS, MINUTE_MS } from '../time/constants';
import type { NightSettings } from '../time/night';

export const PREDICTION_HORIZON_MS = 4 * HOUR_MS;
// Seven full days before today, plus the night before the first of them.
const LOOKBACK_MS = 9 * DAY_MS;
const FADED_OPACITY = 0.35;
const NARROW_WINDOW_MS = 10 * MINUTE_MS;

export interface PredictedItem {
  kind: PredictedKind;
  startFrac: number;
  endFrac: number;
  opacity: number;
  label: string;
  tip: TimelineTip;
}

const ESTIMATE_NOTE = 'Based on the last few days';

export interface PredictionBaby {
  timeZone: string;
  birthDate?: string | null;
  night?: NightSettings | null;
  dayStartMinutes?: number;
}

export function predictionSince(now: Date): string {
  return `${new Date(now.getTime() - LOOKBACK_MS).toISOString().slice(0, 13)}:00:00Z`;
}

export interface Prediction {
  blocks: PredictedBlock[];
  wakeWindow: WakeWindow | null;
}

export function predictAhead(events: readonly BabyEvent[], now: Date, baby: PredictionBaby): Prediction | null {
  const ageMonths = baby.birthDate ? ageInMonths(baby.birthDate, now.toISOString(), baby.timeZone) : null;
  const result = predictDayStatus(events, now, new Date(now.getTime() + PREDICTION_HORIZON_MS), {
    timeZone: baby.timeZone,
    ageMonths,
    night: baby.night,
  });
  return result.status === 'ready' ? { blocks: result.blocks, wakeWindow: result.wakeWindow } : null;
}

function narrow(window: PredictedWindow | undefined): window is undefined {
  return !window || Date.parse(window.to) - Date.parse(window.from) < NARROW_WINDOW_MS;
}

function span(window: PredictedWindow, timeZone: string): string {
  return `${formatTimeOfDay(window.from, timeZone)}–${formatTimeOfDay(window.to, timeZone)}`;
}

function shortSpan(window: PredictedWindow, timeZone: string): string {
  const [from, fromHalf] = formatTimeOfDay(window.from, timeZone).split(' ');
  const to = formatTimeOfDay(window.to, timeZone);
  return to.endsWith(` ${fromHalf}`) ? `${from}–${to}` : span(window, timeZone);
}

export function predictionText(prediction: Prediction | null, now: Date, timeZone: string): StatusText | null {
  if (!prediction) return null;
  if (prediction.wakeWindow) {
    const { text, short } = wakeWindowText(prediction.wakeWindow, now, timeZone);
    return { text, short };
  }
  const { blocks } = prediction;
  const first = blocks[0];
  if (!first) return null;
  const nowMs = now.getTime();
  if (first.kind === 'sleep' && first.continuesRunning) {
    const window = first.endWindow;
    if (Date.parse(first.endedAt) > nowMs) {
      if (!narrow(window)) {
        return { text: `Likely awake ${span(window, timeZone)}`, short: `Awake ${shortSpan(window, timeZone)}` };
      }
      const at = formatTimeOfDay(first.endedAt, timeZone);
      return { text: `Likely awake around ${at}`, short: `Awake ~${at}` };
    }
    if (window && nowMs <= Date.parse(window.to)) {
      const by = formatTimeOfDay(window.to, timeZone);
      return { text: `Likely awake by ${by}`, short: `Awake by ${by}` };
    }
    return { text: 'Sleeping longer than usual', short: 'Longer than usual' };
  }
  const sleep = blocks.find((block) => block.kind === 'sleep' && !block.continuesRunning);
  if (!sleep) return null;
  const window = sleep.startWindow;
  if (narrow(window)) {
    const at = formatTimeOfDay(sleep.startedAt, timeZone);
    return { text: `Likely asleep around ${at}`, short: `Asleep ~${at}` };
  }
  if (nowMs < Date.parse(window.from)) {
    return { text: `Next sleep likely ${span(window, timeZone)}`, short: `Sleep ${shortSpan(window, timeZone)}` };
  }
  if (nowMs <= Date.parse(window.to)) {
    const by = formatTimeOfDay(window.to, timeZone);
    return { text: `Sleep window open until ${by}`, short: `Asleep by ${by}` };
  }
  return { text: 'Past the usual sleep window, likely ready now', short: 'Ready for sleep' };
}

function blockLabel(block: PredictedBlock, timeZone: string): string {
  const range = `${formatTimeOfDay(block.startedAt, timeZone)}–${formatTimeOfDay(block.endedAt, timeZone)}`;
  return `${block.kind === 'sleep' ? 'Likely asleep' : 'Likely feeding'} ${range}`;
}

function uncertainWindow(block: PredictedBlock): PredictedWindow | undefined {
  const window = block.continuesRunning ? block.endWindow : block.startWindow;
  return narrow(window) ? undefined : window;
}

export function betweenTimes(window: PredictedWindow, timeZone: string): string {
  const from = formatTimeOfDay(window.from, timeZone);
  const to = formatTimeOfDay(window.to, timeZone);
  const period = to.slice(-3);
  return `between ${from.endsWith(period) ? from.slice(0, -3) : from} and ${to}`;
}

function againstUsual(iso: string, window: PredictedWindow): string {
  const at = Date.parse(iso);
  if (at < Date.parse(window.from)) return 'Earlier than usual';
  if (at > Date.parse(window.to)) return 'Later than usual';
  return 'Around the usual time';
}

export function predictedItemTip(block: PredictedBlock, now: Date, timeZone: string): TimelineTip {
  const sleep = block.kind === 'sleep';
  const noun = sleep ? 'sleep' : 'feed';
  const at = (iso: string) => formatTimeOfDay(iso, timeZone);
  const window = uncertainWindow(block);
  if (block.continuesRunning) {
    const nowMs = now.getTime();
    const endsAhead = Date.parse(block.endedAt) > nowMs;
    const over = sleep ? 'awake' : 'done';
    const line = endsAhead
      ? `Likely ${over} around ${at(block.endedAt)}`
      : block.endWindow && nowMs <= Date.parse(block.endWindow.to)
        ? `Likely ${over} by ${at(block.endWindow.to)}`
        : `${sleep ? 'Sleeping' : 'Feeding'} longer than usual`;
    const usual = window && endsAhead ? [`Recent ${noun}s ended ${betweenTimes(window, timeZone)}.`] : [];
    return { title: sleep ? 'Still asleep' : 'Still feeding', lines: [line, ...usual, ESTIMATE_NOTE] };
  }
  const length = formatDuration(Date.parse(block.endedAt) - Date.parse(block.startedAt), { seconds: false });
  const usual = window
    ? [`${againstUsual(block.startedAt, window)}. Recent ${noun}s started ${betweenTimes(window, timeZone)}.`]
    : [];
  return {
    title: `Next ${noun}`,
    lines: [`Likely from ${at(block.startedAt)} to ${at(block.endedAt)} (about ${length})`, ...usual, ESTIMATE_NOTE],
  };
}

export function predictedLayout(
  prediction: Pick<Prediction, 'blocks'> | null,
  window: TimeWindow,
  now: Date,
  timeZone: string,
): { sleep: PredictedItem[]; feeds: PredictedItem[] } {
  const layout: { sleep: PredictedItem[]; feeds: PredictedItem[] } = { sleep: [], feeds: [] };
  for (const block of prediction?.blocks ?? []) {
    const start = Date.parse(block.startedAt);
    const end = Math.max(start, Date.parse(block.endedAt));
    if (end <= window.start.getTime() || start >= window.end.getTime()) continue;
    const ahead = Math.min(1, Math.max(0, start - now.getTime()) / PREDICTION_HORIZON_MS);
    (block.kind === 'sleep' ? layout.sleep : layout.feeds).push({
      kind: block.kind,
      startFrac: fractionOf(window, start),
      endFrac: fractionOf(window, end),
      opacity: 1 - (1 - FADED_OPACITY) * ahead,
      label: blockLabel(block, timeZone),
      tip: predictedItemTip(block, now, timeZone),
    });
  }
  return layout;
}
