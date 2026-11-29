import { render, screen, within } from "@testing-library/react";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { ReactNode } from "react";
import { describe, expect, it, vi } from "vitest";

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
});
