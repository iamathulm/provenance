import type { Page } from "@playwright/test";

export const WIDTHS = [320, 768, 1280] as const;
export const THEMES = ["light", "dark"] as const;
export type Theme = (typeof THEMES)[number];

// Must match THEME_KEY in src/lib/theme-script.ts: the pre-paint script reads it.
const THEME_KEY = "provenance-theme";

/** Routes, with `{id}` standing for the Company KB workspace id found after sign-in. */
export const ROUTES = [
  "/",
  "/sign-in",
  "/workspaces",
  "/w/{id}/chat",
  "/w/{id}/documents",
  "/w/{id}/search",
  "/w/{id}/analytics",
  "/w/{id}/settings",
  "/account",
  "/operator",
] as const;

/** Stores the theme before any page script runs, as the theme switcher would have. */
export async function useTheme(page: Page, theme: Theme): Promise<void> {
  await page.addInitScript(
    ([key, value]) => window.localStorage.setItem(key, value),
    [THEME_KEY, theme],
  );
}

/** Signs in with the demo button on /sign-in; the session cookie stays on the page's context. */
export async function signInAsDemo(page: Page): Promise<void> {
  await page.goto("/sign-in");
  await page.getByRole("button", { name: "Continue as demo user" }).click();
  await page.waitForURL((url) => !url.pathname.startsWith("/sign-in"));
}

/** The Company KB workspace id, read from the first workspace link on /workspaces. */
export async function companyWorkspaceId(page: Page): Promise<string> {
  await page.goto("/workspaces");
  const link = page.locator('a[href^="/w/"]', { hasText: "Company KB" }).first();
  const href = await link.getAttribute("href");
  const id = href?.split("/")[2];
  if (!id) throw new Error("No Company KB workspace link on /workspaces");
  return id;
}

export function resolveRoute(route: string, workspaceId: string): string {
  return route.replace("{id}", workspaceId);
}

/** Lets reveal animations and data fetches finish before a page is measured. */
export async function settle(page: Page, route: string): Promise<void> {
  await page.goto(route, { waitUntil: "networkidle" });
  await page.waitForTimeout(400);
}

/**
 * How many elements in the current viewport are filled with the brand orange (`--color-primary`).
 * DESIGN.md allows one per viewport.
 */
export async function visibleBrandOrange(page: Page): Promise<number> {
  return page.evaluate(() => {
    const probe = document.createElement("span");
    probe.style.backgroundColor = "var(--color-primary)";
    document.body.append(probe);
    const orange = getComputedStyle(probe).backgroundColor;
    probe.remove();

    let count = 0;
    for (const element of document.querySelectorAll("body *")) {
      const style = getComputedStyle(element);
      if (style.backgroundColor !== orange) continue;
      if (style.display === "none" || style.visibility === "hidden" || Number(style.opacity) === 0) {
        continue;
      }
      const box = element.getBoundingClientRect();
      const inView =
        box.width > 0 &&
        box.height > 0 &&
        box.bottom > 0 &&
        box.right > 0 &&
        box.top < window.innerHeight &&
        box.left < window.innerWidth;
      if (inView) count += 1;
    }
    return count;
  });
}
