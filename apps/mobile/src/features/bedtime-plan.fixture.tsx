import { sampleBedtimePlanView, type BedtimePlanSample } from '@babble/api/fixtures';
import { View } from 'react-native';
import { BedtimePlanLine, BedtimePlanSummary } from './bedtime-plan';

function Plan({ sample }: { sample: BedtimePlanSample }) {
  const view = sampleBedtimePlanView(sample);
  return (
    <View className="gap-4">
      <BedtimePlanSummary view={view} plus />
      <BedtimePlanLine view={view} plus />
    </View>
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
