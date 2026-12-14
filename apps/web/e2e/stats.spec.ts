import { expect, test } from '@playwright/test';
import { setSignupMode } from './db';
import { onboard, signUpWithPassword, uniqueEmail } from './helpers';

test.beforeAll(() => setSignupMode('open'));
test.afterAll(() => setSignupMode('invite_only'));

test('stats summarise what has been logged over a range', async ({ page }, testInfo) => {
  await signUpWithPassword(page, uniqueEmail('john', testInfo.project.name));
  await onboard(page);

  await page.getByRole('link', { name: 'Stats' }).filter({ visible: true }).click();
  await expect(page.getByText('Nothing to chart yet')).toBeVisible();

  await page.goto('/');
  await page.getByRole('link', { name: 'Log nappy' }).click();
  await page.getByRole('radio', { name: 'Wet' }).click();
  await page.getByRole('button', { name: 'Save' }).click();

  await page.goto('/stats');
  await expect(
    page.getByText('Showing today so far. Daily averages start once a full day has been logged.'),
  ).toBeVisible();
  for (const title of ['Sleep', 'Feeds', 'Nappies']) {
    await expect(page.getByRole('heading', { name: title })).toBeVisible();
  }
  await expect(page.getByRole('group', { name: 'Nappies per day' })).toBeVisible();
  const nappyBar = page.getByRole('group', { name: 'Nappies per day' }).getByRole('link').last();
  await expect(nappyBar).toHaveAccessibleName(/· Total 1\. Open in timeline$/);
  await nappyBar.hover();
  await expect(page.getByText(/· Total 1$/)).toBeVisible();

  await expect(page.getByRole('radio', { name: 'Today' })).toHaveCount(0);
  await expect(page.getByRole('heading', { name: 'Patterns' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Dashboard' })).toBeVisible();
  const sections = page.getByRole('navigation', { name: 'Stats sections' });
  await expect(sections.getByRole('link')).toHaveText(['Dashboard', 'Growth', 'Patterns']);
  await sections.getByRole('link', { name: 'Growth' }).click();
  await expect(page).toHaveURL(/#stats-section-growth$/);

  await page.getByRole('heading', { name: 'Nappies' }).scrollIntoViewIfNeeded();
  const scrolled = await page.evaluate(() => window.scrollY);
  await page.getByRole('radio', { name: '30d' }).evaluate((radio: HTMLElement) => radio.click());
  await expect(page).toHaveURL(/range=30d/);
  await expect(page.locator('[aria-busy=true]')).toHaveCount(0);
  expect(await page.evaluate(() => window.scrollY)).toBe(scrolled);
  await page.getByRole('radio', { name: 'All' }).click();
  await expect(page).toHaveURL(/range=all/);
  await expect(page.getByRole('heading', { name: 'All-time stats' })).toBeVisible();

  await page.getByRole('radio', { name: '7d' }).click();
  await page.getByRole('button', { name: 'Arrange' }).click();
  await page.getByRole('button', { name: 'Add card' }).click();
  await page
    .getByRole('dialog', { name: 'Add card' })
    .getByRole('button', { name: 'A short note between the cards' })
    .click();
  await page.getByRole('textbox', { name: 'Note' }).fill('Started formula top-ups');
  await page.getByLabel('Arrange Note').getByRole('button', { name: 'Move up' }).click();
  await page.screenshot({ path: testInfo.outputPath('dashboard-arrange.png'), fullPage: true });
  await page.getByRole('button', { name: 'Done' }).click();
  await expect(page.getByText('Started formula top-ups')).toBeVisible();
  await page.reload();
  await expect(page.getByText('Started formula top-ups')).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath('dashboard.png'), fullPage: true });
  await page.getByRole('group', { name: 'Nappies per day' }).getByRole('link').last().click();
  await expect(page).toHaveURL(/\/timeline\?view=day&date=\d{4}-\d{2}-\d{2}&show=nappies$/);
  const lanes = page.getByRole('group', { name: 'Show on the timeline' });
  await expect(lanes.getByRole('button', { name: 'Nappies' })).toHaveAttribute('aria-pressed', 'true');
  await expect(lanes.getByRole('button', { name: 'Sleep' })).toHaveAttribute('aria-pressed', 'false');
  await expect(page.getByRole('link', { name: /^Nappy/ })).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath('timeline-nappies.png') });
  await lanes.getByRole('button', { name: 'Sleep' }).click();
  await expect(page).toHaveURL(/show=sleep%2Cnappies$|show=sleep,nappies$/);
  await page.getByRole('radio', { name: '7d' }).click();
  await expect(page).toHaveURL(/view=7d.*show=sleep/);
});

test('growth is compared with the WHO charts once the sex is set', async ({ page }, testInfo) => {
  await signUpWithPassword(page, uniqueEmail('john', testInfo.project.name));
  await onboard(page);

  await page.getByRole('link', { name: 'Log growth' }).click();
  await page.getByLabel('Weight (kg)').fill('4.1');
  await page.getByRole('button', { name: 'Save' }).click();

  await page.goto('/stats');
  const growth = page.locator('[aria-labelledby=stats-growth]');
  await expect(growth.getByText('4.10 kg')).toBeVisible();
  await expect(growth.getByText("Set Olivia's sex in")).toBeVisible();

  await page.goto('/settings');
  await page.getByRole('radio', { name: 'Girl' }).click();
  await page.getByRole('button', { name: 'Save changes' }).first().click();
  await expect(page.getByText('Saved.')).toBeVisible();

  await page.goto('/stats');
  await expect(growth.getByText(/^(\d+(st|nd|rd|th)|below 1st) percentile$/)).toBeVisible();
  await expect(growth.getByText("Set Olivia's sex in")).toHaveCount(0);
  const point = growth.getByRole('img', { name: /4\.10 kg · (\d+(st|nd|rd|th)|below 1st) percentile$/ });
  await point.hover();
  await expect(growth.getByText(/4\.10 kg · (\d+(st|nd|rd|th)|below 1st) percentile$/)).toBeVisible();
  await growth.screenshot({ path: testInfo.outputPath('growth-tip.png') });

  await page.goto('/');
  await page.getByRole('link', { name: 'Log growth' }).click();
  await expect(page.getByLabel('Weight (kg)')).toHaveAttribute('placeholder', /^Last: 4\.1 kg · /);
  await expect(page.getByLabel('Length (cm)')).not.toHaveAttribute('placeholder');
});
