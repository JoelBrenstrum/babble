import { sampleBedtimePlanView, type BedtimePlanSample } from '@babble/api/fixtures';
import { fireEvent, render, screen } from '@testing-library/react-native';
import { router } from 'expo-router';
import { BedtimePlanHidden, BedtimePlanLine, BedtimePlanSummary, WindDownBanner } from './bedtime-plan';

jest.mock('expo-router', () => ({ router: { push: jest.fn() } }));

const renderSummary = (sample: BedtimePlanSample, plus = false) =>
  render(<BedtimePlanSummary view={sampleBedtimePlanView(sample)} plus={plus} />);

const renderLine = (sample: BedtimePlanSample) => render(<BedtimePlanLine view={sampleBedtimePlanView(sample)} />);

const openPlan = () => fireEvent.press(screen.getByRole('button', { name: /^Bedtime plan: / }));

const stepCount = () =>
  ['Asleep for a nap', 'Up from the nap', 'Asleep for the night'].reduce(
    (count, title) => count + screen.queryAllByText(title).length,
    0,
  );

beforeEach(() => jest.mocked(router.push).mockClear());

describe('BedtimePlanSummary', () => {
  it('shows the next step and the rest of the day', async () => {
    await renderSummary('onTrack');
    expect(screen.getByText('Nap around 3:20 pm')).toBeTruthy();
    expect(screen.getByText('up 4:05 · nap 5:40 · up 6:25 · bed 8:00')).toBeTruthy();
    expect(screen.queryByText('Plus')).toBeNull();
    expect(screen.queryByText('Aim for these times')).toBeNull();
  });

  it('marks the plan as a Plus feature when billing is on', async () => {
    await renderSummary('onTrack', true);
    expect(screen.getByText('Plus')).toBeTruthy();
  });

  it('opens the full plan in a sheet and closes it again', async () => {
    await renderSummary('onTrack');
    await openPlan();
    expect(screen.getByText('Aim for these times')).toBeTruthy();
    expect(stepCount()).toBe(5);
    expect(screen.getByText('in 20m')).toBeTruthy();
    expect(
      screen.getByText(
        'A guide, not a rule. Based on 1h 35m wake windows and 45m naps, the usual over the last 7 days, and it moves as the day does.',
      ),
    ).toBeTruthy();

    await fireEvent.press(screen.getByRole('button', { name: 'Close' }));
    expect(screen.queryByText('Aim for these times')).toBeNull();
  });

  it('lists every step of a long morning in the sheet', async () => {
    await renderSummary('morning');
    expect(screen.getByText('9 more steps, then bed 8:00 pm')).toBeTruthy();
    await openPlan();
    expect(stepCount()).toBe(11);
  });

  it('closes the sheet and opens Settings from the bedtime', async () => {
    await renderSummary('onTrack');
    await openPlan();
    await fireEvent.press(screen.getByLabelText('Bedtime tonight 8:00 pm, change in Settings'));
    expect(router.push).toHaveBeenCalledWith('/settings');
    expect(screen.queryByText('Aim for these times')).toBeNull();
  });

  it('moves the day along when a nap is late', async () => {
    await renderSummary('napOverdue');
    expect(screen.getByText('Ready for a nap · usual time was 3:20 pm')).toBeTruthy();
    expect(screen.getByText('up 4:20 · nap 5:55 · up 6:40 · bed 8:15')).toBeTruthy();

    await openPlan();
    expect(screen.getByText('15m past')).toBeTruthy();
    expect(screen.getByText('Later than usual, so the rest of the day has moved along')).toBeTruthy();
  });

  it('shows the running nap above the likely wake-up', async () => {
    await renderSummary('napRunning');
    await openPlan();
    expect(screen.getByText('Napping now')).toBeTruthy();
    expect(screen.getByText('Since 3:18 pm')).toBeTruthy();
    expect(screen.getByText('Sleeping until 4:35 pm still fits bedtime by 8:30 pm')).toBeTruthy();
  });

  it('lists the naps so far beside their ideal times', async () => {
    await renderSummary('drifted');
    await openPlan();
    expect(screen.getByText('The day so far')).toBeTruthy();
    expect(screen.getByText('Woke up')).toBeTruthy();
    expect(screen.getByText('Ideal 6:45 am')).toBeTruthy();
    expect(screen.getAllByText('Nap')).toHaveLength(3);
  });

  it('switches to where the day ends up with no changes', async () => {
    await renderSummary('lateNap');
    await openPlan();
    await fireEvent.press(screen.getByRole('radio', { name: 'No changes' }));
    expect(screen.getByText('If nothing changes, bedtime lands around 8:50 pm')).toBeTruthy();
    expect(screen.queryByText('Aim for these times')).toBeNull();

    await fireEvent.press(screen.getByRole('button', { name: 'Close' }));
    await openPlan();
    expect(screen.getByText('Aim for these times')).toBeTruthy();
  });

  it('looks back on the day once she is down for the night', async () => {
    await renderSummary('dayOver');
    await openPlan();
    expect(screen.getByText('How today went')).toBeTruthy();
    expect(screen.getByText('3 naps in all. The ideal day has 5.')).toBeTruthy();
  });

  it('explains when the times are typical for the age', async () => {
    await renderSummary('typical');
    await openPlan();
    expect(
      screen.getByText(
        "Using typical times for this age: 1h 45m wake windows and 45m naps. It switches to Olivia's own once a few days of sleep are logged.",
      ),
    ).toBeTruthy();
  });
});

describe('BedtimePlanLine', () => {
  it('sums up the plan in one line', async () => {
    await renderLine('onTrack');
    expect(screen.getByText('Planned nap around 3:20 pm, then bed around 8:00 pm')).toBeTruthy();
  });

  it('says when a nap is overdue', async () => {
    await renderLine('napOverdue');
    expect(screen.getByText('Ready for a nap usual time was 3:20 pm · bed around 8:15 pm')).toBeTruthy();
  });

  it('opens the same sheet', async () => {
    await renderLine('morning');
    await openPlan();
    expect(screen.getByText('Aim for these times')).toBeTruthy();
    expect(stepCount()).toBe(11);
  });
});

describe('hiding the plan', () => {
  const hiding = { hide: jest.fn(async () => true), show: null, hiddenUntil: null, busy: false, error: null };

  it('offers to hide the plan from the sheet', async () => {
    await render(<BedtimePlanSummary view={sampleBedtimePlanView('onTrack')} hiding={hiding} />);
    await openPlan();
    await fireEvent.press(screen.getByRole('button', { name: 'Hide until tomorrow' }));
    expect(hiding.hide).toHaveBeenCalledTimes(1);
  });

  it('can bring a hidden plan back', async () => {
    const show = jest.fn(async () => true);
    await render(<BedtimePlanHidden hiding={{ ...hiding, hide: null, show, hiddenUntil: '7:00 am' }} />);
    await fireEvent.press(screen.getByRole('button', { name: 'Show the bedtime plan' }));
    expect(show).toHaveBeenCalledTimes(1);
  });
});

describe('WindDownBanner', () => {
  it('shows the reminder', async () => {
    await render(<WindDownBanner text="Time to wind down · bed around 8:00 pm" />);
    expect(screen.getByText('Time to wind down · bed around 8:00 pm')).toBeTruthy();
  });
});
