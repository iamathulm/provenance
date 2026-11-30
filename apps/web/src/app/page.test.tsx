import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { ReactNode } from "react";
import { describe, expect, it, vi } from "vitest";

// WebGL is not available in jsdom: the particle field is checked in the browser.
vi.mock("@/components/bits/Particles", () => ({ default: () => <canvas data-testid="particles" /> }));

import Home from "./page";

vi.mock("next/link", () => ({
  default: ({ href, children, ...props }: { href: string; children: ReactNode }) => (
    <a href={href} {...props}>
      {children}
    </a>
  ),
}));

describe("Landing page", () => {
  it("names the category and the buyer in the h1, inside main", () => {
    render(<Home />);

    expect(screen.getByRole("main")).toBeDefined();
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe(
      "Document Q&A with a cited source for every answer",
    );
  });

  it("states a hard fact on the first screen", () => {
    render(<Home />);
    const hero = screen.getByRole("region", { name: "Introduction" });

    expect(within(hero).getByText(/21 company files and 8 research papers/)).toBeDefined();
  });

  it("uses one wording for the main action and sends it to sign-in", () => {
    render(<Home />);
    const actions = screen.getAllByRole("link", { name: "Try the demo" });

    expect(actions.length).toBeGreaterThanOrEqual(2); // hero and close
    expect(actions.every((a) => a.getAttribute("href") === "/sign-in")).toBe(true);
  });

  it("shows the measured numbers from the evaluation report", () => {
    render(<Home />);
    const report = readFileSync(join(__dirname, "../../../../docs/eval-report.md"), "utf8");
    const results = screen.getByRole("region", { name: "Measured on the test split" });

    for (const value of ["0.92", "0.81", "1.00"]) {
      expect(report).toContain(value);
      expect(within(results).getAllByText(value).length).toBeGreaterThan(0);
    }
  });

  it("does not call answer measures held out, as the report does not", () => {
    render(<Home />);
    const results = screen.getByRole("region", { name: "Measured on the test split" });

    expect(results.textContent).not.toMatch(/kept out of tuning|held-out questions/i);
    expect(results.textContent).toContain("the answer prompt was chosen on these questions");
  });

  it("lets landing sections grow with their content", () => {
    const css = readFileSync(join(__dirname, "globals.css"), "utf8");
    const screenRule = css.slice(css.indexOf(".screen"));

    // A fixed height let content spill under the next section on short screens (the report link
    // became unclickable at 1024x600).
    expect(screenRule).not.toContain("  height: calc");
    expect(screenRule).toContain("min-height: calc(var(--h, 1) * 100svh)");
  });

  it("keeps colours in tokens", () => {
    const source = readFileSync(join(__dirname, "page.tsx"), "utf8");

    expect(source).not.toMatch(/#[0-9a-f]{3,8}\b/i);
  });

  it("opens the header menu as cards with real links and closes it with Escape", async () => {
    render(<Home />);
    const toggle = screen.getByRole("button", { expanded: false });
    expect(toggle.getAttribute("aria-expanded")).toBe("false");

    fireEvent.click(toggle);

    await waitFor(() => expect(toggle.getAttribute("aria-expanded")).toBe("true"));
    const menu = screen.getByRole("navigation", { name: "Site" });
    expect(within(menu).getByRole("link", { name: "Evaluation report" }).getAttribute("href")).toContain("docs/eval-report.md");
    expect(within(menu).getByRole("link", { name: "Source on GitHub" }).getAttribute("href")).toContain("github.com");

    fireEvent.keyDown(document, { key: "Escape" });
    await waitFor(() => expect(toggle.getAttribute("aria-expanded")).toBe("false"));
  });

  it("draws the calm particle field behind the hero, hidden from assistive tech", async () => {
    render(<Home />);
    const hero = screen.getByRole("region", { name: "Introduction" });

    const field = await within(hero).findByTestId("particles");
    expect(field.closest("[aria-hidden=true]")).not.toBeNull();
  });

  it("reveals section headings and bodies as they scroll in", () => {
    render(<Home />);

    for (const name of ["The answer and its source, side by side", "How a question is answered", "Measured on the test split"]) {
      expect(screen.getByRole("heading", { level: 2, name })).toBeDefined();
    }
    expect(document.querySelectorAll("[data-reveal]").length).toBeGreaterThanOrEqual(4);
  });

  it("keeps reveal content visible without JavaScript", () => {
    const css = readFileSync(join(__dirname, "globals.css"), "utf8");

    expect(css).toContain("html:not(.js) [data-reveal]");
  });

  it("keeps toasts above dialogs: the toaster sits outside the spark layer", () => {
    const layout = readFileSync(join(__dirname, "layout.tsx"), "utf8");

    expect(layout.indexOf("<Toaster")).toBeGreaterThan(layout.indexOf("</Providers>"));
  });
});
