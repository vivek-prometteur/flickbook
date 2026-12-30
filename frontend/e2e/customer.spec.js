import { expect, test } from '@playwright/test';
import {
  expectNoSidewaysScroll,
  freeSeats,
  holdAndPay,
  openShow,
  registerCustomer,
  fakeCheckout,
} from './helpers.js';

test('a customer registers, books seats, sees the ticket, cancels and is refunded', async ({
  page,
}) => {
  await fakeCheckout(page);
  await registerCustomer(page);
  await expectNoSidewaysScroll(page);
  await openShow(page);
  await expectNoSidewaysScroll(page);

  // The seats are picked with the keyboard alone: one Tab stop, arrow keys, Space.
  const first = freeSeats(page).first();
  await first.focus();
  await page.keyboard.press('Space');
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('Space');
  await expect(page.getByRole('button', { name: /· Selected$/ })).toHaveCount(2);
  await expect(page.locator('[data-seat-id][tabindex="0"]')).toHaveCount(1);

  await holdAndPay(page);
  await expect(page.getByRole('img', { name: 'Ticket QR code' })).toBeVisible();
  await expectNoSidewaysScroll(page);

  await page.getByRole('link', { name: 'My bookings' }).first().click();
  await expect(page.getByRole('heading', { name: 'My bookings' })).toBeVisible();
  await expect(page.getByText('Confirmed', { exact: true })).toBeVisible();
  await expectNoSidewaysScroll(page);
  await page.getByRole('main').getByRole('link', { name: 'Avengers: Doomsday' }).click();
  await expect(page.getByRole('img', { name: 'Ticket QR code' })).toBeVisible();

  await page.getByRole('button', { name: 'Cancel booking' }).click();
  await page.getByRole('button', { name: 'Yes, cancel booking' }).click();
  await expect(page.getByText('Cancelled', { exact: true })).toBeVisible();
  await expect(page.getByRole('img', { name: 'Ticket QR code' })).toHaveCount(0);
  // The worker sends the refund to the gateway; the page follows it by itself.
  await expect(page.getByText(/^Refunded: ₹/)).toBeVisible({ timeout: 40 * 1000 });
  await expectNoSidewaysScroll(page);
});
