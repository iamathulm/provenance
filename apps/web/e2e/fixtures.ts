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
 * The most elements filled with an orange token (`--color-primary` or the brighter `--color-brand`)
 * in view at once, over every scroll position of the page. DESIGN.md allows one per viewport.
 */
export async function visibleBrandOrange(page: Page): Promise<number> {
  const stops = await page.evaluate(() =>
    Math.max(1, Math.ceil(document.documentElement.scrollHeight / window.innerHeight)),
  );
  let most = 0;
  for (let stop = 0; stop < stops; stop += 1) {
    await page.evaluate((index) => window.scrollTo(0, index * window.innerHeight), stop);
    await page.waitForTimeout(500); // reveal effects start when an element scrolls into view
    most = Math.max(most, await orangeInView(page));
  }
  await page.evaluate(() => window.scrollTo(0, 0));
  return most;
}

async function orangeInView(page: Page): Promise<number> {
  return page.evaluate(() => {
    const probe = document.createElement("span");
    const colours: string[] = [];
    document.body.append(probe);
    for (const token of ["--color-primary", "--color-brand"]) {
      probe.style.backgroundColor = `var(${token})`;
      colours.push(getComputedStyle(probe).backgroundColor);
    }
    probe.remove();

    const hidden = (element: Element): boolean => {
      for (let node: Element | null = element; node; node = node.parentElement) {
        const style = getComputedStyle(node);
        if (style.display === "none" || style.visibility === "hidden" || Number(style.opacity) === 0) {
          return true;
        }
      }
      return false;
    };

    let count = 0;
    for (const element of document.querySelectorAll("body *")) {
      if (!colours.includes(getComputedStyle(element).backgroundColor)) continue;
      const box = element.getBoundingClientRect();
      const inView =
        box.width > 0 &&
        box.height > 0 &&
        box.bottom > 0 &&
        box.right > 0 &&
        box.top < window.innerHeight &&
        box.left < window.innerWidth;
      if (inView && !hidden(element)) count += 1;
    }
    return count;
  });
}
