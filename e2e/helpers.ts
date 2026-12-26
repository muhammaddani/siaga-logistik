import { type Browser, type BrowserContextOptions, expect, type Page } from '@playwright/test';

export async function signIn(
  browser: Browser,
  username: string,
  { password = 'siaga-demo-2026', ...options }: BrowserContextOptions & { password?: string } = {},
): Promise<Page> {
  const page = await (await browser.newContext(options)).newPage();
  await page.goto('/');
  await page.getByLabel('Nama pengguna').fill(username);
  await page.getByLabel('Kata sandi').fill(password);
  await page.getByRole('button', { name: 'Masuk' }).click();
  await expect(page.getByRole('navigation')).toBeVisible();
  return page;
}

export const open = (page: Page, name: string) =>
  page.getByRole('navigation').getByRole('link', { name, exact: true }).click();
