import { sampleBedtimePlanView, type BedtimePlanSample } from '@babble/api/fixtures';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { FixtureRouter } from '#/fixtures/router';
import { BedtimePlanLine, BedtimePlanSummary } from './bedtime-plan';

function renderSummary(sample: BedtimePlanSample, plus = false) {
  render(
    <FixtureRouter>
      <BedtimePlanSummary view={sampleBedtimePlanView(sample)} plus={plus} />
    </FixtureRouter>,
  );
  return screen.findByRole('button', { name: /^Bedtime plan: / });
}

function renderLine(sample: BedtimePlanSample) {
  render(
    <FixtureRouter>
      <BedtimePlanLine view={sampleBedtimePlanView(sample)} />
    </FixtureRouter>,
  );
  return screen.findByRole('button', { name: /^Bedtime plan: / });
}

const steps = (container: HTMLElement) =>
  within(within(container).getByRole('list', { name: 'Steps to bedtime' }))
    .getAllByRole('listitem')
    .map((item) => item.textContent);

describe('BedtimePlanSummary', () => {
  it('shows the next step and the rest of the day', async () => {
    const summary = await renderSummary('onTrack');
    expect(summary).toHaveTextContent('Nap by 3:20 pm');
    expect(summary).toHaveTextContent('up 4:05 · nap 5:40 · up 6:25 · bed 8:00');
    expect(summary).not.toHaveTextContent('Plus');
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('marks the plan as a Plus feature when billing is on', async () => {
    expect(await renderSummary('onTrack', true)).toHaveTextContent('Plus');
  });

  it('opens the full plan in a sheet and closes it again', async () => {
    await userEvent.click(await renderSummary('onTrack'));
    const sheet = screen.getByRole('dialog', { name: 'Bedtime plan' });
    expect(within(sheet).getByRole('heading', { name: 'Aim for these times' })).toBeInTheDocument();
    expect(steps(sheet)).toEqual([
      'Asleep for a napin 20m3:20 pmStart settling now',
      'Up from the nap4:05 pm',
      'Asleep for a nap5:40 pm',
      'Up from the nap6:25 pm',
      'Asleep for the night8:00 pm',
    ]);
    expect(sheet).toHaveTextContent('1h 35m wake windows and 45m naps, the usual over the last 7 days.');

    await userEvent.click(within(sheet).getByRole('button', { name: 'Close' }));
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('lists every step of a long morning in the sheet', async () => {
    const summary = await renderSummary('morning');
    expect(summary).toHaveTextContent('9 more steps, then bed 8:00 pm');
    await userEvent.click(summary);
    expect(steps(screen.getByRole('dialog', { name: 'Bedtime plan' }))).toHaveLength(11);
  });

  it('links the bedtime in the sheet to Settings', async () => {
    await userEvent.click(await renderSummary('onTrack'));
    const link = within(screen.getByRole('dialog', { name: 'Bedtime plan' })).getByRole('link', {
      name: /Bedtime tonight\s*8:00 pm\s*Change/,
    });
    expect(link).toHaveAttribute('href', '/settings');
  });

  it('says what can still be done when a nap is overdue', async () => {
    const summary = await renderSummary('napOverdue');
    expect(summary).toHaveTextContent('Nap overdue · aim was 3:20 pm');
    expect(summary).toHaveTextContent('A 30m nap still has Olivia up by 4:05 pm');
    expect(summary).toHaveClass('bg-caution-soft');

    await userEvent.click(summary);
    expect(steps(screen.getByRole('dialog', { name: 'Bedtime plan' }))[0]).toBe(
      'Asleep for a nap15m past3:20 pmA 30m nap still has Olivia up by 4:05 pm',
    );
  });

  it('shows the running nap above the time to be up by', async () => {
    await userEvent.click(await renderSummary('napRunning'));
    expect(steps(screen.getByRole('dialog', { name: 'Bedtime plan' })).slice(0, 2)).toEqual([
      'Napping now29mSince 3:18 pm',
      'Up from the napin 18m4:05 pmWake Olivia if still asleep',
    ]);
  });

  it('explains when the times are typical for the age', async () => {
    const summary = await renderSummary('typical');
    expect(summary).toHaveTextContent('Typical for this age · bed 8:00 pm');
    await userEvent.click(summary);
    expect(screen.getByRole('dialog', { name: 'Bedtime plan' })).toHaveTextContent(
      "Using typical times for this age: 1h 45m wake windows and 45m naps. It switches to Olivia's own once a few days of sleep are logged.",
    );
  });
});

describe('BedtimePlanLine', () => {
  it('sums up the plan in one line', async () => {
    expect(await renderLine('onTrack')).toHaveTextContent('Planned nap by 3:20 pm, then bed by 8:00 pm');
  });

  it('counts the naps on a long morning', async () => {
    expect(await renderLine('morning')).toHaveTextContent('Planned 5 naps, then bed by 8:00 pm');
  });

  it('turns to caution when a nap is overdue', async () => {
    const line = await renderLine('napOverdue');
    expect(line).toHaveTextContent('Nap overdue aim was 3:20 pm · bed still 8:00 pm');
    expect(line).toHaveClass('bg-caution-soft');
  });

  it('opens the same sheet', async () => {
    await userEvent.click(await renderLine('onTrack'));
    expect(steps(screen.getByRole('dialog', { name: 'Bedtime plan' }))).toHaveLength(5);
  });
});
