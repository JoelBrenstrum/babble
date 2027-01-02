import { babySettingsQuery, eventsSinceQuery, latestEventsQuery, runningEventsQuery, familyAuthors } from '@babble/api';
import { useBedtimePlan, useBedtimePlanHiding, useNow, usePrediction, useUnits } from '@babble/api/react';
import {
  bedtimePlanView,
  feedDueFor,
  feedDueText,
  homeWindow,
  predictionText,
  summariseDay,
  windDownText,
} from '@babble/domain';
import { useQuery } from '@tanstack/react-query';
import { createFileRoute } from '@tanstack/react-router';
import { RunningCard } from '#/features/events/running-card';
import { HomeOverview } from '#/features/home-overview';
import { InstallCard } from '#/features/install-app';
import { useInstall } from '#/lib/install-prompt';

export const Route = createFileRoute('/_app/')({ component: HomePage });

function HomePage() {
  const { babble, baby, family, canLog } = Route.useRouteContext();
  const now = useNow(30_000);
  const units = useUnits(babble.client, baby.id);
  const { window: dayToNow, since } = homeWindow(now, baby);
  const running = useQuery(runningEventsQuery(babble.client, baby.id));
  const latest = useQuery(latestEventsQuery(babble.client, baby.id));
  const recent = useQuery(eventsSinceQuery(babble.client, baby.id, since));
  const settings = useQuery(babySettingsQuery(babble.client, baby.id)).data;
  const install = useInstall();
  const prediction = usePrediction(babble.client, babble.config.billingEnabled, baby, family, now);
  const plan = useBedtimePlan(babble.client, babble.config.billingEnabled, baby, family, now);
  const planHiding = useBedtimePlanHiding(babble.client, babble.config.billingEnabled, baby, family, plan, now, canLog);
  const due = feedDueFor(latest.data ?? [], running.data ?? [], settings, now, baby.timezone);

  return (
    <div className="flex flex-col gap-6">
      <HomeOverview
        baby={baby}
        now={now}
        units={units}
        running={running.data ?? []}
        latest={latest.data ?? []}
        feedDue={due ? feedDueText(due, now, baby.timezone) : null}
        prediction={predictionText(prediction, now, baby.timezone)}
        predictionPlus={babble.config.billingEnabled}
        bedtimePlan={bedtimePlanView(plan, now, { timeZone: baby.timezone, name: baby.name })}
        planHiding={planHiding}
        windDown={windDownText(plan, now, baby.timezone)}
        summary={recent.data ? summariseDay(recent.data, dayToNow) : null}
        canLog={canLog}
        renderRunning={(event) => (
          <RunningCard
            event={event}
            client={babble.client}
            timeZone={baby.timezone}
            members={familyAuthors(family)}
            compact
            readOnly={!canLog}
          />
        )}
      />
      <InstallCard install={install} />
    </div>
  );
}
