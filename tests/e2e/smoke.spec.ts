import { expect, test } from "@playwright/test";

test("marketing landing page renders with single primary CTA and no horizontal overflow", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto("/");
  await expect(page.getByRole("heading", { name: /Know which client is slipping/i })).toBeVisible();
  await expect(page.getByRole("link", { name: /Connect Gmail free/i })).toBeVisible();

  await page.setViewportSize({ width: 390, height: 844 });
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth > document.documentElement.clientWidth
  );
  expect(overflow).toBe(false);
});

test("unauthenticated access to /board redirects to /login", async ({ page }) => {
  await page.goto("/board");
  await expect(page).toHaveURL(/\/login/);
  await expect(page.getByRole("button", { name: /Continue with Google/i })).toBeVisible();
  await expect(page.getByRole("button", { name: /Send sign-in link/i })).toBeVisible();
});

test("signup page renders calmly", async ({ page }) => {
  await page.goto("/signup");
  await expect(page.getByText(/Create your account/i)).toBeVisible();
});
