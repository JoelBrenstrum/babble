import { sampleBedtimePlanView, type BedtimePlanSample } from '@babble/api/fixtures';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { FixtureRouter } from '#/fixtures/router';
import { BedtimePlanHidden, BedtimePlanLine, BedtimePlanSummary } from './bedtime-plan';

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
    expect(summary).toHaveTextContent('Nap around 3:20 pm');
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
      'Asleep for a napin 20m3:20 pm',
      'Up from the nap4:05 pm',
      'Asleep for a nap5:40 pm',
      'Up from the nap6:25 pm',
      'Asleep for the night8:00 pm',
    ]);
    expect(sheet).toHaveTextContent(
      'A guide, not a rule. Based on 1h 35m wake windows and 45m naps, the usual over the last 7 days, and it moves as the day does.',
    );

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
      name: /Bedtime tonight\s*8:00 pm\s*7:30–8:30 pm is fine too\s*Change/,
    });
    expect(link).toHaveAttribute('href', '/settings');
  });

  it('moves the day along when a nap is late', async () => {
    const summary = await renderSummary('napOverdue');
    expect(summary).toHaveTextContent('Ready for a nap · usual time was 3:20 pm');
    expect(summary).toHaveTextContent('up 4:20 · nap 5:55 · up 6:40 · bed 8:15');
    expect(summary).toHaveClass('bg-caution-soft');

    await userEvent.click(summary);
    expect(steps(screen.getByRole('dialog', { name: 'Bedtime plan' }))[0]).toBe(
      'Asleep for a nap15m past3:20 pmLater than usual, so the rest of the day has moved along',
    );
  });

  it('shows the running nap above the likely wake-up', async () => {
    await userEvent.click(await renderSummary('napRunning'));
    expect(steps(screen.getByRole('dialog', { name: 'Bedtime plan' })).slice(0, 2)).toEqual([
      'Napping now29mSince 3:18 pm',
      'Likely awakein 18m4:05 pmSleeping until 4:35 pm still fits bedtime by 8:30 pm',
    ]);
  });

  it('lists the naps so far beside their ideal times', async () => {
    await userEvent.click(await renderSummary('drifted'));
    const sheet = screen.getByRole('dialog', { name: 'Bedtime plan' });
    const past = within(sheet).getByRole('list', { name: 'The day so far' });
    expect(within(past).getAllByRole('listitem')).toHaveLength(4);
    expect(past).toHaveTextContent('Woke up25m early6:20 amIdeal 6:45 am');
    expect(past.compareDocumentPosition(within(sheet).getByRole('list', { name: 'Steps to bedtime' }))).toBe(
      Node.DOCUMENT_POSITION_FOLLOWING,
    );
  });

  it('switches to where the day ends up with no changes', async () => {
    await userEvent.click(await renderSummary('lateNap'));
    const sheet = screen.getByRole('dialog', { name: 'Bedtime plan' });
    expect(within(sheet).getByRole('radio', { name: 'Aim for bedtime', checked: true })).toBeInTheDocument();
    expect(steps(sheet).at(-1)).toContain('8:30 pm');

    await userEvent.click(within(sheet).getByRole('radio', { name: 'No changes' }));
    expect(steps(sheet).at(-1)).toContain('8:50 pm');
    expect(sheet).toHaveTextContent('If nothing changes, bedtime lands around 8:50 pm');
  });

  it('looks back on the day once she is down for the night', async () => {
    await userEvent.click(await renderSummary('dayOver'));
    const past = screen.getByRole('list', { name: 'How today went' });
    expect(past).toHaveTextContent('Asleep for the night20m late8:20 pmIdeal 8:00 pm');
    expect(screen.getByText('3 naps in all. The ideal day has 5.')).toBeInTheDocument();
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
    expect(await renderLine('onTrack')).toHaveTextContent('Planned nap around 3:20 pm, then bed around 8:00 pm');
  });

  it('counts the naps on a long morning', async () => {
    expect(await renderLine('morning')).toHaveTextContent('Planned 5 naps, then bed around 8:00 pm');
  });

  it('turns to caution when a nap is overdue', async () => {
    const line = await renderLine('napOverdue');
    expect(line).toHaveTextContent('Ready for a nap usual time was 3:20 pm · bed around 8:15 pm');
    expect(line).toHaveClass('bg-caution-soft');
  });

  it('opens the same sheet', async () => {
    await userEvent.click(await renderLine('onTrack'));
    expect(steps(screen.getByRole('dialog', { name: 'Bedtime plan' }))).toHaveLength(5);
  });
});

describe('hiding the plan', () => {
  const hiding = { hide: vi.fn(async () => true), show: null, hiddenUntil: null, busy: false, error: null };

  it('offers to hide the plan from the sheet', async () => {
    render(
      <FixtureRouter>
        <BedtimePlanSummary view={sampleBedtimePlanView('onTrack')} hiding={hiding} />
      </FixtureRouter>,
    );
    await userEvent.click(await screen.findByRole('button', { name: /^Bedtime plan: / }));
    await userEvent.click(screen.getByRole('button', { name: 'Hide until tomorrow' }));
    expect(hiding.hide).toHaveBeenCalledOnce();
  });

  it('leaves the choice out for people who only view', async () => {
    await userEvent.click(await renderSummary('onTrack'));
    expect(screen.queryByRole('button', { name: /^Hide until/ })).toBeNull();
  });

  it('can bring a hidden plan back', async () => {
    const show = vi.fn(async () => true);
    render(<BedtimePlanHidden hiding={{ ...hiding, hide: null, show, hiddenUntil: '7:00 am' }} />);
    expect(screen.getByText('Bedtime plan hidden until 7:00 am')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Show the bedtime plan' }));
    expect(show).toHaveBeenCalledOnce();
  });
});
