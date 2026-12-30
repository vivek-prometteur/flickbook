import { expect, test } from '@playwright/test';
import { signIn } from './helpers.js';
import { ADMIN } from './settings.js';

/** 'YYYY-MM-DD', some days from now. */
const day = (offset) => new Date(Date.now() + offset * 86400000).toISOString().slice(0, 10);

test('an admin adds a movie, theatre, screen and show, then cancels the show', async ({ page }) => {
  await signIn(page, ADMIN);

  await page.goto('/admin/movies/new');
  await page.getByLabel('Title').fill('The E2E Movie');
  await page.getByLabel('Duration (minutes)').fill('120');
  await page.getByLabel('Release date').fill(day(-1));
  await page.getByRole('button', { name: /Create|Add/ }).click();
  await expect(page).not.toHaveURL(/\/new$/);

  await page.goto('/admin/cities');
  await page
    .getByRole('listitem')
    .filter({ hasText: 'Pune' })
    .getByRole('link', { name: 'Theatres' })
    .click();
  await page.getByLabel('Name').fill('E2E Talkies');
  await page.getByLabel('Address').fill('1 Test Street, Pune');
  await page.getByRole('button', { name: 'Add theatre' }).click();
  await page
    .getByRole('listitem')
    .filter({ hasText: 'E2E Talkies' })
    .getByRole('link', { name: 'Screens' })
    .click();

  await page.getByRole('link', { name: 'Add screen' }).click();
  await page.getByLabel('Screen name').fill('Screen 1');
  await page.getByRole('button', { name: 'Create screen' }).click();
  await expect(page.getByRole('heading', { name: /Screen 1/ })).toBeVisible();

  await page.getByRole('button', { name: 'Schedule a show' }).click();
  await page.getByLabel(/^Movie/).selectOption({ label: await movieOption(page) });
  await page.getByLabel(/^Start/).fill(`${day(3)}T18:00`);
  for (const price of await page.getByLabel(/price/).all()) await price.fill('200');
  await page.getByRole('button', { name: 'Schedule', exact: true }).click();
  const show = page.getByRole('listitem').filter({ hasText: 'The E2E Movie' });
  await expect(show).toContainText('SCHEDULED');

  await show.getByRole('button', { name: 'Cancel show' }).click();
  await show.getByLabel(/^Reason/).fill('Projector is broken');
  await show.getByRole('button', { name: 'Yes, cancel this show' }).click();
  await expect(show).toContainText('CANCELLED');

  await page.goto('/admin/audit-log?action=show.cancelled');
  await expect(page.getByRole('row').filter({ hasText: 'Projector is broken' })).toContainText(
    ADMIN.email,
  );
});

/** The full text of our movie's option, e.g. "The E2E Movie (hi, 120 min, from …)". */
async function movieOption(page) {
  const option = page.getByRole('option', { name: /The E2E Movie/ });
  await expect(option).toBeAttached();
  return option.textContent();
}
