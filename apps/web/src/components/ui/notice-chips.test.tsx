import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { AlarmClock, Moon } from 'lucide-react';
import { describe, expect, it } from 'vitest';
import { NoticeChips, type Notice } from './notice-chips';

const notices: Notice[] = [
  { key: 'feed', tone: 'feed', icon: AlarmClock, short: 'Feed in 42m', text: 'Next feed due in 42m' },
  { key: 'sleep', tone: 'sleep', icon: Moon, short: 'Settle in 23m', text: 'Start settling in 23m' },
];

const chip = (name: string) => screen.getByRole('button', { name });
const panel = (text: string) => screen.getByText(text).closest('[id]');

describe('NoticeChips', () => {
  it('starts collapsed', () => {
    render(<NoticeChips notices={notices} />);
    expect(chip('Feed in 42m')).toHaveAttribute('aria-expanded', 'false');
    expect(panel('Next feed due in 42m')).toHaveAttribute('inert');
  });

  it('shows the full text on tap and hides it on a second tap', async () => {
    render(<NoticeChips notices={notices} />);
    await userEvent.click(chip('Feed in 42m'));
    expect(chip('Feed in 42m')).toHaveAttribute('aria-expanded', 'true');
    expect(chip('Feed in 42m')).toHaveAttribute('aria-controls', panel('Next feed due in 42m')!.id);
    expect(panel('Next feed due in 42m')).not.toHaveAttribute('inert');
    await userEvent.click(chip('Feed in 42m'));
    expect(panel('Next feed due in 42m')).toHaveAttribute('inert');
  });

  it('opens one notice at a time', async () => {
    render(<NoticeChips notices={notices} />);
    await userEvent.click(chip('Feed in 42m'));
    await userEvent.click(chip('Settle in 23m'));
    expect(panel('Next feed due in 42m')).toHaveAttribute('inert');
    expect(panel('Start settling in 23m')).not.toHaveAttribute('inert');
  });

  it('stays open when the wording changes', async () => {
    const { rerender } = render(<NoticeChips notices={notices} />);
    await userEvent.click(chip('Feed in 42m'));
    rerender(<NoticeChips notices={[{ ...notices[0]!, short: 'Feed in 41m', text: 'Next feed due in 41m' }]} />);
    expect(chip('Feed in 41m')).toHaveAttribute('aria-expanded', 'true');
  });

  it('renders nothing without notices', () => {
    const { container } = render(<NoticeChips notices={[]} />);
    expect(container).toBeEmptyDOMElement();
  });
});
