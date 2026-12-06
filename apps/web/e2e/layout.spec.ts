import { expect, test } from "@playwright/test";

import {
  ROUTES,
  THEMES,
  WIDTHS,
  companyWorkspaceId,
  resolveRoute,
  settle,
  signInAsDemo,
  useTheme,
  visibleBrandOrange,
} from "./fixtures";

// NFR-06: no horizontal page scroll at 320, 768 and desktop widths, and at most one orange element
// in view (DESIGN.md), on every screen, in both themes.
for (const theme of THEMES) {
  for (const width of WIDTHS) {
    test(`layout holds at ${width}px in the ${theme} theme`, async ({ page }) => {
      await useTheme(page, theme);
      await page.setViewportSize({ width, height: 900 });
      await signInAsDemo(page);
      const workspaceId = await companyWorkspaceId(page);

      const problems: string[] = [];
      for (const route of ROUTES) {
        const path = resolveRoute(route, workspaceId);
        await settle(page, path);
        const overflow = await page.evaluate(
          () => document.documentElement.scrollWidth - window.innerWidth,
        );
        if (overflow > 0) problems.push(`${route}: scrolls sideways by ${overflow}px`);
        const orange = await visibleBrandOrange(page);
        if (orange > 1) problems.push(`${route}: ${orange} orange elements in view`);
      }
      expect(problems).toEqual([]);
    });
  }
}
