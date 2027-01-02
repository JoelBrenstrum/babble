import { sampleBaby, sampleFamily, sampleRunningFeed, sampleRunningSleep } from '@babble/api/fixtures';
import { applySessionAction } from '@babble/domain';
import { fixtureClient } from '#/fixtures/client';
import { FixtureRouter } from '#/fixtures/router';
import { RunningCard } from './running-card';

const now = new Date();
const feed = sampleRunningFeed(now);

function Card({ event, compact }: { event: typeof feed; compact?: boolean }) {
  return (
    <FixtureRouter>
      <div className="mx-auto max-w-md">
        <RunningCard
          event={event}
          client={fixtureClient}
          timeZone={sampleBaby.timezone}
          members={sampleFamily.members}
          compact={compact}
        />
      </div>
    </FixtureRouter>
  );
}

export default {
  Feeding: <Card event={feed} />,
  Paused: <Card event={applySessionAction(feed, { kind: 'pause' }, now)} />,
  Napping: <Card event={sampleRunningSleep(now)} />,
  'Feeding · collapsed': <Card event={feed} compact />,
  'Paused · collapsed': <Card event={applySessionAction(feed, { kind: 'pause' }, now)} compact />,
  'Napping · collapsed': <Card event={sampleRunningSleep(now)} compact />,
};
