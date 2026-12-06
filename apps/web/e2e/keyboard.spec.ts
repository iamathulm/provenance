import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

import { companyWorkspaceId, settle, signInAsDemo } from "./fixtures";

// Keyboard only: after sign-in, every step below is driven by `page.keyboard`, with focus moved by
// Tab or by the same `focus()` a screen reader's "jump to" would use. The one exception is choosing
// a file, which the operating system's file dialog does and a script cannot press.
const QUESTION = "What are the standard payment terms for vendor invoices?";

async function tabTo(page: Page, matches: () => Promise<boolean>, limit = 60): Promise<void> {
  for (let i = 0; i < limit; i += 1) {
    await page.keyboard.press("Tab");
    if (await matches()) return;
  }
  throw new Error(`Focus never reached the target in ${limit} Tab presses`);
}

test.describe("keyboard-only flows", () => {
  let workspaceId = "";

  test.beforeEach(async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    await signInAsDemo(page);
    workspaceId = await companyWorkspaceId(page);
  });

  test("the skip link moves focus into the main content", async ({ page }) => {
    await settle(page, `/w/${workspaceId}/documents`);
    await page.keyboard.press("Tab");
    await expect(page.getByRole("link", { name: "Skip to content" })).toBeFocused();
    await page.keyboard.press("Enter");
    await page.keyboard.press("Tab");
    const insideMain = await page.evaluate(() => document.activeElement?.closest("#main") !== null);
    expect(insideMain).toBe(true);
  });

  test("a file can be uploaded", async ({ page }) => {
    await settle(page, `/w/${workspaceId}/documents`);
    await page.getByRole("button", { name: "Upload documents" }).focus();
    await page.keyboard.press("Enter");
    const dialog = page.getByRole("dialog", { name: "Upload documents" });
    await expect(dialog).toBeVisible();
    await dialog.locator('input[type="file"]').setInputFiles({
      name: `keyboard-check-${Date.now()}.txt`,
      mimeType: "text/plain",
      buffer: Buffer.from("A short note written by the keyboard end-to-end check.\n"),
    });
    await expect(dialog.getByRole("list", { name: "Selected files" })).toBeVisible();
    await dialog.getByRole("button", { name: "Upload files" }).focus();
    await page.keyboard.press("Enter");
    const done = dialog.getByRole("button", { name: "Done" });
    await expect(done).toBeVisible({ timeout: 30_000 });
    await done.focus();
    await page.keyboard.press("Enter");
    await expect(dialog).toBeHidden();
  });

  test("a search runs and lists hits", async ({ page }) => {
    await settle(page, `/w/${workspaceId}/search`);
    await page.getByLabel("Query").focus();
    await page.keyboard.type("payment terms for vendor invoices");
    await page.keyboard.press("Enter");
    await expect(page.locator('[aria-label^="1. "]').first()).toBeVisible({ timeout: 60_000 });
  });

  test("a citation opens the source drawer and focus returns to it", async ({ page }) => {
    await settle(page, `/w/${workspaceId}/chat`);
    // Retrieval warms its models on the first search, and the recorded answer needs the same
    // sources the recording had.
    await page.request.post(`/api/v1/workspaces/${workspaceId}/search`, { data: { query: QUESTION } });
    await page.getByLabel("Question").focus();
    await page.keyboard.type(QUESTION);
    await page.keyboard.press("Enter");

    const answer = page.getByRole("article", { name: "Answer" });
    const chip = answer.getByRole("button").first();
    await expect(chip).toBeVisible({ timeout: 90_000 });

    await page.getByLabel("Question").focus();
    await tabTo(page, () => chip.evaluate((el) => el === document.activeElement));
    await page.keyboard.press("Enter");

    const drawer = page.getByRole("dialog");
    await expect(drawer).toBeVisible();
    const focusInside = await drawer.evaluate((el) => el.contains(document.activeElement));
    expect(focusInside).toBe(true);

    // The drawer is its own surface: scan it open, with an answer behind it.
    const { violations } = await new AxeBuilder({ page })
      .withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"])
      .analyze();
    expect(violations.filter((v) => v.impact === "critical" || v.impact === "serious")).toEqual([]);

    await page.keyboard.press("Escape");
    await expect(drawer).toBeHidden();
    await expect(chip).toBeFocused();
  });
});
