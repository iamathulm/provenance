import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const tokensCss = readFileSync(join(__dirname, "tokens.css"), "utf8");
const globalsCss = readFileSync(join(__dirname, "..", "app", "globals.css"), "utf8");

const declares = (css: string, token: string) => new RegExp(String.raw`${token}\s*:`).test(css);

const REQUIRED_TOKENS = [
  "--color-canvas",
  "--color-surface-bone",
  "--color-surface-sand",
  "--color-surface-card",
  "--color-surface-dark",
  "--color-surface-deep",
  "--color-hairline",
  "--color-hairline-strong",
  "--color-divider-dark",
  "--color-ink",
  "--color-body",
  "--color-charcoal",
  "--color-mute",
  "--color-ash",
  "--color-stone",
  "--color-on-dark",
  "--color-on-dark-mute",
  "--color-brand",
  "--color-primary",
  "--color-primary-pressed",
  "--color-on-primary",
  "--color-link",
  "--color-badge-success",
  "--color-surface-success",
  "--color-badge-warning",
  "--color-surface-warning",
  "--color-badge-error",
  "--color-surface-error",
  "--color-highlight-citation",
  "--color-ring-focus",
  "--radius-xs",
  "--radius-sm",
  "--radius-md",
  "--radius-lg",
  "--radius-full",
  "--spacing-xxs",
  "--spacing-xs",
  "--spacing-sm",
  "--spacing-md",
  "--spacing-lg",
  "--spacing-xl",
  "--spacing-xxl",
  "--spacing-xxxl",
  "--spacing-section",
  "--spacing-band",
];

const FONT_TOKENS = ["--font-display", "--font-sans", "--font-mono"];

describe("design tokens", () => {
  it.each(REQUIRED_TOKENS)("declares %s", (token) => {
    expect(declares(tokensCss, token)).toBe(true);
  });

  it.each(FONT_TOKENS)("maps font role %s in globals.css", (token) => {
    expect(declares(globalsCss, token)).toBe(true);
  });

  it("matches declarations with whitespace before the colon", () => {
    expect(declares("--color-ink : #202020;", "--color-ink")).toBe(true);
  });

  it("uses the exact surface and brand values from the design brief", () => {
    expect(tokensCss).toMatch(/--color-canvas:\s*#f9f7f3;/);
    expect(tokensCss).toMatch(/--color-brand:\s*#ea2804;/);
  });

  it("uses WCAG AA-compliant values for text-bearing orange and status colors", () => {
    expect(tokensCss).toMatch(/--color-primary:\s*#c01f00;/);
    expect(tokensCss).toMatch(/--color-link:\s*#c01f00;/);
    expect(tokensCss).toMatch(/--color-badge-success:\s*#1f6e4a;/);
  });

  it("never lets shadcn remap the primary color away from the token", () => {
    expect(declares(globalsCss, "--color-primary")).toBe(false);
  });
});

/** Hex colours declared inside the dark-theme block (`[data-theme="dark"]`). */
function darkTokens(): Map<string, string> {
  const block = tokensCss.match(/\[data-theme="dark"\]\s*\{([^}]*)\}/)?.[1] ?? "";
  return new Map([...block.matchAll(/(--color-[a-z-]+):\s*(#[0-9a-f]{6})/gi)].map((m) => [m[1], m[2]]));
}

function luminance(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

/** Hex colours declared in the light theme block (the first `@theme`). */
function lightTokens(): Map<string, string> {
  const block = tokensCss.slice(tokensCss.indexOf("@theme {"), tokensCss.indexOf("}", tokensCss.indexOf("@theme {")));
  return new Map([...block.matchAll(/(--color-[a-z-]+): (#[0-9a-f]{6})/gi)].map((m) => [m[1], m[2]]));
}

describe("sand surface", () => {
  it.each(["--color-ink", "--color-body", "--color-charcoal"])("%s is readable on it in the light theme", (fg) => {
    const light = lightTokens();

    expect(contrast(light.get(fg) ?? "#000000", light.get("--color-surface-sand") ?? "#ffffff")).toBeGreaterThanOrEqual(4.5);
  });

  it("is also set for the system dark preference, not only the explicit dark theme", () => {
    const system = tokensCss.slice(tokensCss.indexOf("@media (prefers-color-scheme: dark)"));

    expect(system).toContain("--color-surface-sand");
  });
});

describe("dark theme tokens", () => {
  it("keeps the brief's fixed dark values", () => {
    const dark = darkTokens();
    expect(dark.get("--color-canvas")).toBe("#181817");
    expect(dark.get("--color-surface-card")).toBe("#202020");
    expect(dark.get("--color-highlight-citation")).toBe("#3d3122");
  });

  it.each([
    // [foreground, background, minimum]
    ["--color-ink", "--color-canvas", 4.5],
    ["--color-body", "--color-canvas", 4.5],
    ["--color-body", "--color-surface-card", 4.5],
    ["--color-charcoal", "--color-surface-card", 4.5],
    ["--color-charcoal", "--color-surface-bone", 4.5],
    ["--color-ink", "--color-surface-sand", 4.5],
    ["--color-body", "--color-surface-sand", 4.5],
    ["--color-charcoal", "--color-surface-sand", 4.5],
    ["--color-mute", "--color-canvas", 4.5],
    ["--color-link", "--color-canvas", 4.5],
    ["--color-on-action", "--color-action", 4.5],
    ["--color-ink", "--color-highlight-citation", 4.5],
    ["--color-badge-success", "--color-surface-success", 4.5],
    ["--color-badge-warning", "--color-surface-warning", 4.5],
    ["--color-badge-error", "--color-surface-error", 4.5],
    ["--color-charcoal", "--color-canvas", 3], // input and pill boundaries
    ["--color-action", "--color-canvas", 3], // the dark button's own edge
  ])("%s on %s meets %s:1", (fg, bg, minimum) => {
    const dark = darkTokens();
    const ratio = contrast(dark.get(fg as string) ?? "#000000", dark.get(bg as string) ?? "#000000");
    expect(ratio).toBeGreaterThanOrEqual(minimum as number);
  });

  it("switches themes before the first paint and follows the system when unset", () => {
    expect(tokensCss).toMatch(/@media \(prefers-color-scheme: dark\)\s*\{\s*:root:not\(\[data-theme="light"\]\)/);
  });
});
