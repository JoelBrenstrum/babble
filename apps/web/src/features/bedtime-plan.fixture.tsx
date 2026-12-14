import { sampleBedtimePlanView, type BedtimePlanSample } from '@babble/api/fixtures';
import { FixtureRouter } from '#/fixtures/router';
import { BedtimePlanLine, BedtimePlanSummary } from './bedtime-plan';

function Plan({ sample }: { sample: BedtimePlanSample }) {
  const view = sampleBedtimePlanView(sample);
  return (
    <FixtureRouter>
      <div className="flex max-w-md flex-col gap-4">
        <BedtimePlanSummary view={view} plus />
        <BedtimePlanLine view={view} plus />
      </div>
    </FixtureRouter>
  );
}

export default {
  'On track': <Plan sample="onTrack" />,
  'Nap overdue': <Plan sample="napOverdue" />,
  'Nap running': <Plan sample="napRunning" />,
  'Last wake window': <Plan sample="lastWakeWindow" />,
  'Morning, 11 steps': <Plan sample="morning" />,
  'Typical for age': <Plan sample="typical" />,
};
