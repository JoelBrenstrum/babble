import { sampleBedtimePlanView, type BedtimePlanSample } from '@babble/api/fixtures';
import { FixtureRouter } from '#/fixtures/router';
import { BedtimePlanLine, BedtimePlanSummary } from './bedtime-plan';

const hiding = { hide: async () => true, show: null, hiddenUntil: null, busy: false, error: null };

function Plan({ sample }: { sample: BedtimePlanSample }) {
  const view = sampleBedtimePlanView(sample);
  return (
    <FixtureRouter>
      <div className="flex max-w-md flex-col gap-4">
        <BedtimePlanSummary view={view} plus hiding={hiding} />
        <BedtimePlanLine view={view} plus />
      </div>
    </FixtureRouter>
  );
}

export default {
  'On track': <Plan sample="onTrack" />,
  'Nap overdue': <Plan sample="napOverdue" />,
  'Nap running': <Plan sample="napRunning" />,
  'Bringing bedtime back': <Plan sample="lateNap" />,
  'Later bedtime': <Plan sample="offTarget" />,
  'Whole day, drifting': <Plan sample="drifted" />,
  'Day over': <Plan sample="dayOver" />,
  Overnight: <Plan sample="overnight" />,
  'Last wake window': <Plan sample="lastWakeWindow" />,
  'Morning, 11 steps': <Plan sample="morning" />,
  'Typical for age': <Plan sample="typical" />,
};
