import { sampleBaby, sampleRunningSleep } from '@babble/api/fixtures';
import { dayLayout, dayWindow, fractionOf, type TimelineLane } from '@babble/domain';
import { act, createEvent, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { FixtureRouter } from '#/fixtures/router';
import { DayTimeline } from './day-timeline';

const timeZone = sampleBaby.timezone;
const now = new Date('2026-10-13T00:30:00Z');
const window = dayWindow('2026-10-13', timeZone, 0);

function renderTimeline(at: Date, shownAt: Date = at, lanes?: TimelineLane[]) {
  const nap = { ...sampleRunningSleep(at), startedAt: new Date(at.getTime() - 72 * 60_000).toISOString() };
  render(
    <FixtureRouter>
      <DayTimeline
        layout={dayLayout([nap], window, at)}
        ticks={[{ frac: 0, label: '12am' }]}
        timeZone={timeZone}
        units="metric"
        now={shownAt}
        nowFrac={fractionOf(window, at.getTime())}
        lanes={lanes}
      />
    </FixtureRouter>,
  );
}

describe('DayTimeline', () => {
  it('measures a running sleep against the time it is given', async () => {
    renderTimeline(now);
    expect(await screen.findByText('1h 12m')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /^Sleep .*running$/ })).toBeInTheDocument();
  });

  it('follows the time as it moves on', async () => {
    renderTimeline(now, new Date(now.getTime() + 30 * 60_000));
    expect(await screen.findByText('1h 42m')).toBeInTheDocument();
  });

  it('only draws the lanes it is asked to', async () => {
    renderTimeline(now, now, ['nappies', 'pumps']);
    expect(await screen.findByText('Nappies')).toBeInTheDocument();
    expect(screen.getByText('Pumps')).toBeInTheDocument();
    expect(screen.queryByText('Sleep')).not.toBeInTheDocument();
    expect(screen.queryByText('1h 12m')).not.toBeInTheDocument();
  });

  it('shows a summary when an entry is hovered', async () => {
    renderTimeline(now);
    const sleep = await screen.findByRole('link', { name: /^Sleep / });
    fireEvent.mouseEnter(sleep);
    expect(screen.getByText(/ – now · 1h 12m so far$/)).toBeInTheDocument();
    fireEvent.mouseLeave(sleep);
    expect(screen.queryByText(/so far$/)).not.toBeInTheDocument();
  });

  it('draws minor hours as unlabelled lines', async () => {
    const nap = { ...sampleRunningSleep(now), startedAt: new Date(now.getTime() - 72 * 60_000).toISOString() };
    render(
      <FixtureRouter>
        <DayTimeline
          layout={dayLayout([nap], window, now)}
          ticks={[
            { frac: 0, label: '00' },
            { frac: 1 / 24, label: '01', minor: true },
            { frac: 2 / 24, label: '02', minor: true },
            { frac: 3 / 24, label: '03' },
          ]}
          timeZone={timeZone}
          units="metric"
          now={now}
          nowFrac={null}
        />
      </FixtureRouter>,
    );
    expect(await screen.findByText('03')).toBeInTheDocument();
    expect(screen.queryByText('01')).not.toBeInTheDocument();
    expect(screen.getAllByTestId('hour-line')).toHaveLength(2);
  });

  it('explains a predicted block and shades its likely range', async () => {
    const nap = { ...sampleRunningSleep(now), startedAt: new Date(now.getTime() - 72 * 60_000).toISOString() };
    const tip = {
      title: 'Next sleep',
      lines: [
        'Likely from 2:10 pm to 3:20 pm (about 1h 10m)',
        'Around the usual time. Recent sleeps started between 2:00 and 2:30 pm.',
        'Based on the last few days',
      ],
    };
    render(
      <FixtureRouter>
        <DayTimeline
          layout={dayLayout([nap], window, now)}
          ticks={[]}
          timeZone={timeZone}
          units="metric"
          now={now}
          nowFrac={null}
          predicted={{
            sleep: [
              {
                kind: 'sleep',
                startFrac: 0.55,
                endFrac: 0.6,
                opacity: 0.8,
                label: 'Likely asleep 2:10 pm–3:20 pm',
                tip,
              },
            ],
            feeds: [],
          }}
        />
      </FixtureRouter>,
    );
    const block = await screen.findByRole('button', { name: 'Likely asleep 2:10 pm–3:20 pm' });
    fireEvent.mouseEnter(block);
    expect(screen.getByText('Likely from 2:10 pm to 3:20 pm (about 1h 10m)')).toBeInTheDocument();
    fireEvent.mouseLeave(block);
    expect(screen.queryByText('Likely from 2:10 pm to 3:20 pm (about 1h 10m)')).not.toBeInTheDocument();
  });

  it('draws the bedtime plan in a wider sleep lane, with the night labelled inside its block', async () => {
    render(
      <FixtureRouter>
        <DayTimeline
          layout={dayLayout([], window, now)}
          ticks={[]}
          timeZone={timeZone}
          units="metric"
          now={now}
          nowFrac={null}
          planned={[
            {
              kind: 'nap',
              late: false,
              startFrac: 0.64,
              endFrac: 0.67,
              text: '3:20–4:05',
              label: 'Planned nap 3:20 pm–4:05 pm',
            },
            {
              kind: 'nap',
              late: true,
              startFrac: 0.7,
              endFrac: 0.73,
              text: '5:00 · 15m past',
              label: 'Planned nap, due at 5:00 pm',
            },
            {
              kind: 'bed',
              late: false,
              startFrac: 0.83,
              endFrac: 1,
              text: 'Bed by 8:00 pm',
              label: 'Planned bedtime 8:00 pm',
            },
          ]}
        />
      </FixtureRouter>,
    );
    const nap = await screen.findByRole('img', { name: 'Planned nap 3:20 pm–4:05 pm' });
    expect(nap).toHaveTextContent('3:20–4:05');
    expect(nap).toHaveStyle({ top: '64%', height: '3%' });
    expect(screen.getByRole('img', { name: 'Planned nap, due at 5:00 pm' })).toHaveClass('text-on-caution');
    expect(screen.getByRole('img', { name: 'Planned bedtime 8:00 pm' })).toHaveTextContent('Bed by 8:00 pm');
    expect(screen.getByTestId('day-timeline').style.gridTemplateColumns).toContain('1.6fr');
  });

  it('keeps a valid grid when the plan is drawn with only the sleep lane shown', async () => {
    render(
      <FixtureRouter>
        <DayTimeline
          layout={dayLayout([], window, now)}
          ticks={[]}
          timeZone={timeZone}
          units="metric"
          now={now}
          nowFrac={null}
          lanes={['sleep']}
          planned={[
            { kind: 'bed', late: false, startFrac: 0.83, endFrac: 1, text: 'Bed by 8:00 pm', label: 'Bedtime' },
          ]}
        />
      </FixtureRouter>,
    );
    expect(await screen.findByRole('img', { name: 'Bedtime' })).toBeInTheDocument();
    expect(screen.getByTestId('day-timeline').style.gridTemplateColumns).toBe('2.25rem repeat(1, minmax(0, 1fr))');
  });

  it('moves the words of a planned block below the now line that crosses it', async () => {
    render(
      <FixtureRouter>
        <DayTimeline
          layout={dayLayout([], window, now)}
          ticks={[]}
          timeZone={timeZone}
          units="metric"
          now={now}
          nowFrac={0.65}
          planned={[
            { kind: 'nap', late: true, startFrac: 0.64, endFrac: 0.68, text: '3:20 · 15m past', label: 'Late nap' },
            { kind: 'nap', late: false, startFrac: 0.74, endFrac: 0.78, text: '5:40–6:25', label: 'Next nap' },
          ]}
        />
      </FixtureRouter>,
    );
    expect(await screen.findByText('3:20 · 15m past')).toHaveStyle({ top: '25%' });
    expect(screen.getByText('5:40–6:25').style.top).toBe('');
  });

  it('draws recorded entries above predicted blocks so an overlap still opens the entry', async () => {
    const nap = { ...sampleRunningSleep(now), startedAt: now.toISOString() };
    const tip = { title: 'Likely awake', lines: [] };
    render(
      <FixtureRouter>
        <DayTimeline
          layout={dayLayout([nap], window, now)}
          ticks={[]}
          timeZone={timeZone}
          units="metric"
          now={now}
          nowFrac={fractionOf(window, now.getTime())}
          predicted={{
            sleep: [
              {
                kind: 'sleep',
                startFrac: fractionOf(window, now.getTime()),
                endFrac: 0.2,
                opacity: 1,
                label: 'Likely asleep',
                tip,
              },
            ],
            feeds: [],
          }}
        />
      </FixtureRouter>,
    );
    const block = await screen.findByRole('button', { name: 'Likely asleep' });
    const sleep = screen.getByRole('link', { name: /^Sleep / });
    expect(block.compareDocumentPosition(sleep) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  describe('on a phone', () => {
    afterEach(() => vi.useRealTimers());

    it('shows the summary on a long press instead of opening the entry', async () => {
      renderTimeline(now);
      const sleep = await screen.findByRole('link', { name: /^Sleep / });
      vi.useFakeTimers();
      const press = createEvent.pointerDown(sleep);
      Object.defineProperty(press, 'pointerType', { value: 'touch' });
      fireEvent(sleep, press);
      act(() => vi.advanceTimersByTime(500));
      fireEvent.pointerUp(sleep);
      expect(screen.getByText(/ – now · 1h 12m so far$/)).toBeInTheDocument();
      expect(fireEvent.click(sleep)).toBe(false);
    });
  });
});
