import { sampleBaby, sampleFamily } from '@babble/api/fixtures';
import type { FeedDueText, StatusText } from '@babble/domain';
import { render, screen } from '@testing-library/react-native';
import { HomeOverview } from './home-overview';

jest.mock('expo-router', () => ({ Link: ({ children }: { children: React.ReactNode }) => children }));

function renderHome(feedDue: FeedDueText | null, prediction: StatusText | null = null) {
  return render(
    <HomeOverview
      family={sampleFamily}
      baby={sampleBaby}
      now={new Date()}
      units="metric"
      running={[]}
      latest={[]}
      summary={null}
      renderRunning={() => null}
      feedDue={feedDue}
      prediction={prediction}
    />,
  );
}

describe('HomeOverview notices', () => {
  it('shows the next feed and the likely wake-up as chips', async () => {
    await renderHome(
      { text: 'Overdue 10m · Left side next', short: 'Feed 10m overdue · L', overdue: true },
      { text: 'Likely awake around 3:20 pm', short: 'Awake ~3:20 pm' },
    );
    expect(screen.getByRole('button', { name: 'Feed 10m overdue · L' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Awake ~3:20 pm' })).toBeTruthy();
  });

  it('has no chips without a due feed or a prediction', async () => {
    await renderHome(null);
    expect(screen.queryByText(/^(Feed|Awake) /)).toBeNull();
  });
});

describe('HomeOverview for read-only members', () => {
  it('hides the log buttons', async () => {
    await render(
      <HomeOverview
        family={sampleFamily}
        baby={sampleBaby}
        now={new Date()}
        units="metric"
        running={[]}
        latest={[]}
        summary={null}
        renderRunning={() => null}
        canLog={false}
      />,
    );
    expect(screen.getByText('Nappy')).toBeTruthy();
    expect(screen.queryByLabelText(/^Log /)).toBeNull();
  });

  it('shows them to everyone who can log', async () => {
    await renderHome(null);
    expect(screen.getByLabelText('Log nappy')).toBeTruthy();
  });
});
