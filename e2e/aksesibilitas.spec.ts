import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';
import { open, signIn } from './helpers.ts';

const PAGES: Record<string, string[]> = {
  admin: [
    'Ringkasan',
    'Permintaan',
    'Alokasi',
    'Pengiriman',
    'Stok',
    'Laporan',
    'Data induk',
    'Audit',
    'Akun',
  ],
  'gudang.padang': ['Ringkasan', 'Pengiriman', 'Stok'],
  'posko.melati': ['Ringkasan', 'Permintaan', 'Stok'],
};

for (const colorScheme of ['light', 'dark'] as const) {
  test(`semua halaman memenuhi WCAG 2.2 AA di ponsel, tema ${colorScheme}`, async ({ browser }) => {
    test.slow();
    for (const [username, pages] of Object.entries(PAGES)) {
      const page = await signIn(browser, username, {
        colorScheme,
        viewport: { width: 375, height: 780 },
      });
      for (const name of pages) {
        await open(page, name);
        await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
        await page.waitForLoadState('networkidle');
        const { violations } = await new AxeBuilder({ page })
          .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
          .analyze();
        const found = violations.map(
          (v) => `${v.id}: ${v.nodes[0]?.html} ${v.nodes[0]?.failureSummary}`,
        );
        expect.soft(found, `${username} · ${name}`).toEqual([]);
        const overflow = await page.evaluate(
          () => document.documentElement.scrollWidth - window.innerWidth,
        );
        expect.soft(overflow, `${username} · ${name} melebar ke samping`).toBeLessThanOrEqual(0);
      }
      await page.context().close();
    }
  });
}
