import { createFileRoute } from '@tanstack/react-router';
import { GuidePage } from '#/features/guide/guide-page';

export const Route = createFileRoute('/guide')({
  head: () => ({
    meta: [
      { title: 'Reports and the dashboard · babble' },
      {
        name: 'description',
        content:
          'How to build your own baby tracking charts in babble: measures, splits, filters, nine chart types, templates, saving, and the family dashboard.',
      },
    ],
  }),
  loader: ({ context }) => ({ signedIn: context.babble.savedSession() !== null }),
  component: GuideRoute,
});

function GuideRoute() {
  const { signedIn } = Route.useLoaderData();
  const { babble } = Route.useRouteContext();
  return <GuidePage signedIn={signedIn} billingEnabled={babble.config.billingEnabled} />;
}
