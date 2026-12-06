import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Locator, type Page } from "@playwright/test";

import { companyWorkspaceId, settle, signInAsDemo } from "./fixtures";

// Keyboard only: after sign-in, each control below is reached with Tab (so it has to be in the tab
// order) and used with Enter, Escape or typing. Three things are not the keyboard: sign-in, one
// setup request that warms the search models, and choosing a file, which the operating system's
// file dialog does and a script cannot press.
const QUESTION = "What are the standard payment terms for vendor invoices?";
const TAGS = ["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"];

/** Presses Tab until `target` has focus (it may already). */
async function tabTo(page: Page, target: Locator, limit = 80): Promise<void> {
  for (let i = 0; i <= limit; i += 1) {
    if (await target.evaluate((el) => el === document.activeElement)) return;
    await page.keyboard.press("Tab");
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

  test("a citation opens the source drawer and focus returns to it", async ({ page }) => {
    await settle(page, `/w/${workspaceId}/chat`);
    // The first search loads the retrieval models. The recorded answer was made with them warm, and
    // a cold search can fall back to fusion order, which changes the prompt and misses the recording.
    const warm = await page.request.post(`/api/v1/workspaces/${workspaceId}/search`, {
      data: { query: QUESTION },
    });
    expect(warm.ok()).toBe(true);

    await tabTo(page, page.getByLabel("Question"));
    await page.keyboard.type(QUESTION);
    await page.keyboard.press("Enter");

    const answer = page.getByRole("article", { name: "Answer" });
    const chip = answer.getByRole("button").first();
    // The answer card says so when the question was not answered (a missing recording shows as
    // "Interrupted"); waiting for a chip alone would take the full 90 s to fail.
    const failure = answer.getByText(/Interrupted|Not enough evidence|Blocked by a guardrail/);
    await expect(chip.or(failure).first()).toBeVisible({ timeout: 90_000 });
    if (await failure.first().isVisible()) {
      throw new Error(
        `The question was not answered ("${await failure.first().innerText()}"). If the API log says ` +
          "no recorded answer, re-record it (docs/progress.md, P7b B).",
      );
    }

    await tabTo(page, chip);
    await page.keyboard.press("Enter");

    const drawer = page.getByRole("dialog");
    await expect(drawer).toBeVisible();
    const focusInside = await drawer.evaluate((el) => el.contains(document.activeElement));
    expect(focusInside).toBe(true);

    // The drawer is its own surface: scan it open, with an answer behind it.
    const { violations } = await new AxeBuilder({ page }).withTags(TAGS).analyze();
    expect(violations.filter((v) => v.impact === "critical" || v.impact === "serious")).toEqual([]);

    await page.keyboard.press("Escape");
    await expect(drawer).toBeHidden();
    await expect(chip).toBeFocused();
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
    const name = `keyboard-check-${Date.now()}.txt`;
    await settle(page, `/w/${workspaceId}/documents`);
    await tabTo(page, page.getByRole("button", { name: "Upload documents" }));
    await page.keyboard.press("Enter");
    const dialog = page.getByRole("dialog", { name: "Upload documents" });
    await expect(dialog).toBeVisible();
    await dialog.locator('input[type="file"]').setInputFiles({
      name,
      mimeType: "text/plain",
      buffer: Buffer.from("A short note written by the keyboard end-to-end check.\n"),
    });
    await expect(dialog.getByRole("list", { name: "Selected files" })).toBeVisible();
    await tabTo(page, dialog.getByRole("button", { name: "Upload files" }));
    await page.keyboard.press("Enter");
    const done = dialog.getByRole("button", { name: "Done" });
    await expect(done).toBeVisible({ timeout: 30_000 });
    await tabTo(page, done);
    await page.keyboard.press("Enter");
    await expect(dialog).toBeHidden();

    // Leave the workspace as it was: the chat test's recorded answer depends on its contents.
    const listed = await page.request.get(`/api/v1/workspaces/${workspaceId}/documents`);
    const mine = ((await listed.json()) as { id: string; filename: string }[]).find(
      (document) => document.filename === name,
    );
    expect(mine).toBeDefined();
    await page.request.delete(`/api/v1/workspaces/${workspaceId}/documents/${mine?.id}`);
  });

  test("a search runs and lists hits", async ({ page }) => {
    await settle(page, `/w/${workspaceId}/search`);
    await tabTo(page, page.getByLabel("Query"));
    await page.keyboard.type("payment terms for vendor invoices");
    await page.keyboard.press("Enter");
    await expect(page.locator('[aria-label^="1. "]').first()).toBeVisible({ timeout: 60_000 });
  });
});
