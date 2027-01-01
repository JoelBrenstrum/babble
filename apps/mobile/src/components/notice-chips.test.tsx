import { fireEvent, render, screen } from '@testing-library/react-native';
import { AlarmClock, Moon } from 'lucide-react-native';
import { AccessibilityInfo, Animated } from 'react-native';
import { NoticeChips, type Notice } from './notice-chips';

const notices: Notice[] = [
  { key: 'feed', tone: 'feed', icon: AlarmClock, short: 'Feed in 42m', text: 'Next feed due in 42m' },
  { key: 'sleep', tone: 'sleep', icon: Moon, short: 'Settle in 23m', text: 'Start settling in 23m' },
];

describe('NoticeChips', () => {
  it('shows the full text on tap and hides it on a second tap', async () => {
    await render(<NoticeChips notices={notices} />);
    expect(screen.queryByText('Next feed due in 42m')).toBeNull();
    await fireEvent.press(screen.getByRole('button', { name: 'Feed in 42m' }));
    expect(screen.getByText('Next feed due in 42m')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Feed in 42m', expanded: true })).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Feed in 42m' }));
    expect(screen.queryByText('Next feed due in 42m')).toBeNull();
  });

  it('opens one notice at a time', async () => {
    await render(<NoticeChips notices={notices} />);
    await fireEvent.press(screen.getByRole('button', { name: 'Feed in 42m' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Settle in 23m' }));
    expect(screen.queryByText('Next feed due in 42m')).toBeNull();
    expect(screen.getByText('Start settling in 23m')).toBeTruthy();
  });
});

describe('NoticeChips entrance', () => {
  afterEach(() => jest.restoreAllMocks());

  it.each([
    ['waits while the motion preference is unknown', () => new Promise<boolean>(() => undefined), 0],
    ['skips the animation when motion is reduced', () => Promise.resolve(true), 0],
    ['skips the animation when the preference cannot be read', () => Promise.reject(new Error('unavailable')), 0],
    ['animates each chip when motion is allowed', () => Promise.resolve(false), notices.length],
  ])('%s', async (_name, preference, springs) => {
    jest.spyOn(AccessibilityInfo, 'isReduceMotionEnabled').mockImplementation(preference);
    const spring = jest.spyOn(Animated, 'spring');
    await render(<NoticeChips notices={notices} />);
    expect(spring).toHaveBeenCalledTimes(springs);
  });
});
