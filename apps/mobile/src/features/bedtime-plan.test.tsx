import { sampleBedtimePlanView, type BedtimePlanSample } from '@babble/api/fixtures';
import { fireEvent, render, screen } from '@testing-library/react-native';
import { router } from 'expo-router';
import { BedtimePlanLine, BedtimePlanSummary } from './bedtime-plan';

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
    expect(screen.getByText('Nap by 3:20 pm')).toBeTruthy();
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
    expect(screen.getByText('1h 35m wake windows and 45m naps, the usual over the last 7 days.')).toBeTruthy();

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

  it('says what can still be done when a nap is overdue', async () => {
    await renderSummary('napOverdue');
    expect(screen.getByText('Nap overdue · aim was 3:20 pm')).toBeTruthy();
    expect(screen.getByText('A 30m nap still has Olivia up by 4:05 pm')).toBeTruthy();

    await openPlan();
    expect(screen.getByText('15m past')).toBeTruthy();
    expect(screen.getAllByText('A 30m nap still has Olivia up by 4:05 pm')).toHaveLength(2);
  });

  it('shows the running nap above the time to be up by', async () => {
    await renderSummary('napRunning');
    await openPlan();
    expect(screen.getByText('Napping now')).toBeTruthy();
    expect(screen.getByText('Since 3:18 pm')).toBeTruthy();
    expect(screen.getByText('Wake Olivia if still asleep')).toBeTruthy();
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
    expect(screen.getByText('Planned nap by 3:20 pm, then bed by 8:00 pm')).toBeTruthy();
  });

  it('says when a nap is overdue', async () => {
    await renderLine('napOverdue');
    expect(screen.getByText('Nap overdue aim was 3:20 pm · bed still 8:00 pm')).toBeTruthy();
  });

  it('opens the same sheet', async () => {
    await renderLine('morning');
    await openPlan();
    expect(screen.getByText('Aim for these times')).toBeTruthy();
    expect(stepCount()).toBe(11);
  });
});
