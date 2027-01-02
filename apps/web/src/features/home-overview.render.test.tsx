import { sampleBaby } from '@babble/api/fixtures';
import type { FeedDueText, StatusText } from '@babble/domain';
import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { FixtureRouter } from '#/fixtures/router';
import { HomeOverview } from './home-overview';

function renderHome(
  feedDue: FeedDueText | null,
  prediction: StatusText | null = null,
  predictionPlus = false,
  canLog = true,
  windDown: string | null = null,
) {
  render(
    <FixtureRouter>
      <HomeOverview
        baby={sampleBaby}
        now={new Date()}
        units="metric"
        running={[]}
        latest={[]}
        summary={null}
        renderRunning={() => null}
        feedDue={feedDue}
        prediction={prediction}
        predictionPlus={predictionPlus}
        canLog={canLog}
        windDown={windDown}
      />
    </FixtureRouter>,
  );
}

const feedDue: FeedDueText = {
  text: 'Next feed due in 42m · Left side next',
  short: 'Feed in 42m · L',
  overdue: false,
};
const prediction: StatusText = { text: 'Likely asleep around 2:10 pm', short: 'Asleep ~2:10 pm' };

describe('HomeOverview notices', () => {
  it('shows the next feed and the next sleep as chips', async () => {
    renderHome(feedDue, prediction);
    expect(await screen.findByRole('button', { name: 'Feed in 42m · L' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Asleep ~2:10 pm' })).toBeInTheDocument();
  });

  it('uses the caution tone for an overdue feed', async () => {
    renderHome({ text: 'Overdue 10m', short: 'Feed 10m overdue', overdue: true });
    expect(await screen.findByRole('button', { name: 'Feed 10m overdue' })).toHaveClass('bg-caution-soft');
  });

  it('marks the prediction as a Plus feature only when billing is on', async () => {
    renderHome(null, prediction, true);
    expect((await screen.findByText(prediction.text)).closest('p')).toHaveTextContent('Plus');
  });

  it('leaves the Plus mark off when billing is off', async () => {
    renderHome(null, prediction);
    expect((await screen.findByText(prediction.text)).closest('p')).not.toHaveTextContent('Plus');
  });

  it('has no chips without a due feed or a prediction', async () => {
    renderHome(null);
    await screen.findByText('Breastfeed');
    expect(screen.queryByRole('button', { expanded: false })).toBeNull();
  });
});

describe('HomeOverview log buttons', () => {
  it('offers a log button for each tracker', async () => {
    renderHome(null);
    expect(await screen.findByRole('link', { name: 'Log nappy' })).toBeInTheDocument();
  });

  it('leaves log buttons out for read-only members', async () => {
    renderHome(null, null, false, false);
    await screen.findByText('Breastfeed');
    expect(screen.queryByRole('link', { name: /^Log / })).toBeNull();
  });
});

describe('HomeOverview wind-down banner', () => {
  it('shows when it is time to wind down', async () => {
    renderHome(null, null, false, true, 'Time to wind down · bed around 8:00 pm');
    expect(await screen.findByRole('status')).toHaveTextContent('Time to wind down · bed around 8:00 pm');
  });
});
