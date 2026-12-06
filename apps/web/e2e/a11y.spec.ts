import { mkdirSync, writeFileSync } from "node:fs";

import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";

import {
  ROUTES,
  THEMES,
  companyWorkspaceId,
  resolveRoute,
  settle,
  signInAsDemo,
  useTheme,
} from "./fixtures";

// NFR-06: no critical WCAG 2.2 AA violations. Critical ones fail the run; serious ones are listed
// in test-results/a11y-serious-<project>.json for docs/a11y-report.md, with the checks axe could not decide
// (it cannot read text over images or gradients) under `needsReview`.
const AXE_WIDTHS = [1280, 320] as const;
const TAGS = ["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"];

type Finding = { route: string; theme: string; width: number; rule: string; nodes: number };
const serious: Finding[] = [];
const needsReview: Finding[] = [];

test.afterAll(() => {
  mkdirSync("test-results", { recursive: true });
  // One file per project: each project loads this module on its own.
  const file = `test-results/a11y-serious-${test.info().project.name}.json`;
  writeFileSync(file, JSON.stringify({ serious, needsReview }, null, 2));
});

for (const theme of THEMES) {
  for (const width of AXE_WIDTHS) {
    test(`no critical violations at ${width}px in the ${theme} theme`, async ({ page }) => {
      await useTheme(page, theme);
      await page.setViewportSize({ width, height: 900 });
      await signInAsDemo(page);
      const workspaceId = await companyWorkspaceId(page);

      const critical: string[] = [];
      for (const route of ROUTES) {
        await settle(page, resolveRoute(route, workspaceId));
        const { violations, incomplete } = await new AxeBuilder({ page }).withTags(TAGS).analyze();
        for (const check of incomplete) {
          needsReview.push({ route, theme, width, rule: check.id, nodes: check.nodes.length });
        }
        for (const violation of violations) {
          if (violation.impact === "critical") {
            critical.push(`${route}: ${violation.id} (${violation.nodes.length} nodes)`);
          } else if (violation.impact === "serious") {
            serious.push({
              route,
              theme,
              width,
              rule: violation.id,
              nodes: violation.nodes.length,
            });
          }
        }
      }
      expect(critical).toEqual([]);
    });
  }
}
