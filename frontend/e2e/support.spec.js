import { expect, test } from '@playwright/test';
import {
  freeSeats,
  holdAndPay,
  openShow,
  registerCustomer,
  signIn,
  fakeCheckout,
} from './helpers.js';
import { ADMIN, PASSWORD, WEB_URL } from './settings.js';

/** A customer with one confirmed booking, in a browser of their own. */
async function bookAsNewCustomer(browser) {
  const context = await browser.newContext();
  const page = await context.newPage();
  await fakeCheckout(page);
  const customer = await registerCustomer(page);
  await openShow(page);
  await freeSeats(page).first().click();
  await holdAndPay(page);
  return { page, customer, close: () => context.close() };
}

test('a ticket lets its holder in once', async ({ browser, page, request }) => {
  const { page: customerPage, close } = await bookAsNewCustomer(browser);
  await customerPage.getByText('The code does not scan?').click();
  const token = await customerPage.getByText(/^[\w-]{43}$/).textContent();
  await close();

  // There is no screen for making someone theatre staff yet, so the admin's API does it.
  const staff = await registerCustomer(page);
  await page.getByRole('button', { name: 'Sign out' }).click();
  await assignToPuneTheatre(request, staff.email);
  await signIn(page, { email: staff.email, password: PASSWORD });

  await page.getByRole('link', { name: 'Scan tickets' }).click();
  const code = page.getByLabel('Ticket code');
  await code.fill(token);
  await code.press('Enter');
  await expect(page.getByText('Admit 1')).toBeVisible();

  await expect(code).toBeFocused(); // ready for the next one
  await code.fill(token);
  await code.press('Enter');
  await expect(page.getByRole('alert')).toContainText('Already used');

  await code.fill('A'.repeat(43));
  await code.press('Enter');
  await expect(page.getByRole('alert')).toContainText('Not a valid ticket');
});

test('an admin finds a booking, cancels it with a reason and refunds everything', async ({
  browser,
  page,
}) => {
  const { customer, close } = await bookAsNewCustomer(browser);
  await close();
  await signIn(page, ADMIN);
  await page.goto('/admin/bookings');
  await page.getByLabel('Search').fill(customer.email);
  await page.getByRole('button', { name: 'Search' }).click();
  await page.getByRole('row').filter({ hasText: customer.email }).getByRole('link').click();

  await page.getByRole('button', { name: 'Cancel and refund' }).click();
  await page.getByRole('button', { name: 'Cancel this booking' }).click();
  await expect(page.getByText('Give a reason (at least 3 characters)')).toBeVisible();
  await page.getByLabel(/^Everything paid/).check();
  await page.getByLabel(/^Reason/).fill('Goodwill for a broken seat');
  await page.getByRole('button', { name: 'Cancel this booking' }).click();
  await expect(page.getByText('CANCELLED', { exact: true })).toBeVisible();
  await expect(page.getByText(/ADMIN_REFUND/)).toBeVisible();
});

test('a customer deletes the account and can no longer sign in', async ({ page }) => {
  const customer = await registerCustomer(page);
  await page.getByRole('link', { name: /My account/ }).click();
  await page.getByRole('button', { name: 'Delete account' }).click();
  await page.getByLabel('Your password').fill('not the password 1');
  await page.getByRole('button', { name: 'Delete my account' }).click();
  await expect(page.getByText('That is not your password.')).toBeVisible();
  await page.getByLabel('Your password').fill(PASSWORD);
  await page.getByRole('button', { name: 'Delete my account' }).click();
  await expect(page.getByRole('link', { name: 'Sign in' })).toBeVisible();

  await page.goto('/login');
  await page.getByLabel('Email').fill(customer.email);
  await page.getByLabel('Password').fill(PASSWORD);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('alert')).toBeVisible();
});

async function assignToPuneTheatre(request, email) {
  const call = async (method, path, { data, token } = {}) => {
    const response = await request.fetch(`/api/v1${path}`, {
      method,
      data,
      headers: { Origin: WEB_URL, ...(token && { Authorization: `Bearer ${token}` }) },
    });
    expect(response.ok(), `${method} ${path}: ${response.status()}`).toBe(true);
    return (await response.json()).data;
  };
  const { accessToken: token } = await call('POST', '/auth/login', { data: ADMIN });
  const { cities } = await call('GET', '/cities');
  const pune = cities.find((city) => city.name === 'Pune');
  const { theatres } = await call('GET', `/admin/theatres?cityId=${pune.id}`, { token });
  const { user } = await call('POST', '/auth/login', { data: { email, password: PASSWORD } });
  await call('PATCH', `/admin/users/${user.id}/role`, {
    token,
    data: {
      role: 'THEATRE_STAFF',
      theatreId: theatres.find((theatre) => theatre.name === 'Cinépolis Westend').id,
      reason: 'End-to-end test',
    },
  });
}
