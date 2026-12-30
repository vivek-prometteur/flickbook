import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { GATEWAY_URL, PASSWORD } from './settings.js';

/**
 * Replaces Razorpay's Checkout (another company's site) with one that pays at once at the fake
 * gateway. The rest of the payment is the real thing.
 */
export async function fakeCheckout(page) {
  await page.exposeFunction('payAtFakeGateway', async (orderId) => {
    const response = await fetch(`${GATEWAY_URL}/test/pay`, {
      method: 'POST',
      body: JSON.stringify({ orderId }),
    });
    return response.json();
  });
  await page.addInitScript(() => {
    window.Razorpay = class {
      constructor(options) {
        this.options = options;
      }
      async open() {
        this.options.handler(await window.payAtFakeGateway(this.options.order_id));
      }
    };
  });
}

/** Registers a new customer and leaves them signed in on the home page. */
export async function registerCustomer(page) {
  const customer = { fullName: 'Asha E2E', email: `asha-${randomUUID()}@e2e.test` };
  await page.goto('/register');
  await page.getByLabel('Full name').fill(customer.fullName);
  await page.getByLabel('Email').fill(customer.email);
  await page.getByLabel('Password', { exact: true }).fill(PASSWORD);
  await page.getByLabel('Confirm password').fill(PASSWORD);
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page.getByRole('button', { name: 'Sign out' })).toBeVisible();
  return customer;
}

export async function signIn(page, { email, password }) {
  await page.goto('/login');
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password').fill(password);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('button', { name: 'Sign out' })).toBeVisible();
}

/** From the home page to the seats of a show of the sample data, on the last day it is shown.
 * Tests that run at the same time get different shows, so they never want the same seat. */
export async function openShow(page) {
  await page.goto('/');
  await page.getByLabel('City').selectOption({ label: 'Pune, Maharashtra' });
  await page.getByRole('link', { name: /Avengers: Doomsday/ }).click();
  await page.getByRole('group', { name: 'Date' }).getByRole('button').last().click();
  await page.getByRole('link', { name: /Audi/ }).nth(test.info().parallelIndex).click();
  await expect(page.getByRole('group', { name: /Seat map/ })).toBeVisible();
}

export const freeSeats = (page) => page.getByRole('button', { name: /· Available$/ });

/** Holds the picked seats, pays, and waits for the confirmed booking. */
export async function holdAndPay(page) {
  await page.getByRole('button', { name: 'Hold seats' }).click();
  await expect(page.getByText(/Held for you/)).toBeVisible();
  await page.getByRole('button', { name: /^Pay/ }).click();
  await expect(page.getByRole('heading', { name: 'Your booking is confirmed' })).toBeVisible();
}

/** Nothing may stick out sideways on a small screen; wide content scrolls in its own box. */
export async function expectNoSidewaysScroll(page) {
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow).toBeLessThanOrEqual(0);
}
