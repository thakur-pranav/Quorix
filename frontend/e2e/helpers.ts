import { expect, type Page } from "@playwright/test";

/**
 * How long a sign-up or sign-in may take to land on its page. Locally it's instant; on the deployed
 * site the first request can hit a cold serverless function that also opens the MongoDB connection
 * and renders the next page (which calls the API), measured at over 5 s, Playwright's default.
 */
export const AUTH_REDIRECT_TIMEOUT = 30_000;

/** Register a brand-new user, which also creates a brand-new, empty organization. */
export async function signUpFreshUser(page: Page, company = "Empty Org Ltd"): Promise<string> {
  const email = `e2e-${Date.now()}-${Math.random().toString(16).slice(2, 8)}@example.com`;
  const password = "correct horse battery";
  await page.goto("/register");
  await page.getByLabel("Full name").fill("E2E Tester");
  await page.getByLabel("Organization name").fill(company);
  await page.getByLabel("Email address").fill(email);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByLabel("Confirm password").fill(password);
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page).toHaveURL(/\/sources$/, { timeout: AUTH_REDIRECT_TIMEOUT });
  return email;
}

/** Sign in with the seeded demo login (scripts/create-demo-user.ts). */
export async function signInAsDemo(page: Page): Promise<void> {
  await page.goto("/login");
  await page.getByLabel("Email address").fill(process.env.DEMO_EMAIL ?? "");
  await page.getByLabel("Password", { exact: true }).fill(process.env.DEMO_PASSWORD ?? "");
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/\/overview$/, { timeout: AUTH_REDIRECT_TIMEOUT });
}

export const hasDemoLogin = Boolean(process.env.DEMO_EMAIL && process.env.DEMO_PASSWORD);
