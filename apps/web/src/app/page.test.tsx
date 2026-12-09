import { render, screen, within } from "@testing-library/react";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { ReactNode } from "react";
import { describe, expect, it, vi } from "vitest";

// WebGL is not available in jsdom: the particle field is checked in the browser.
vi.mock("@/components/bits/Particles", () => ({
  default: ({ field }: { field?: boolean }) => <canvas data-testid="particles" data-field={String(field)} />,
}));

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
    const actions = screen.getAllByRole("link", { name: "Try now" });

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

  it("sizes landing sections by their content, not by the screen", () => {
    const css = readFileSync(join(__dirname, "globals.css"), "utf8");
    const { container } = render(<Home />);

    // Full-screen sections left half of each screen empty.
    expect(css).not.toContain(".screen");
    expect(container.querySelector("main .screen")).toBeNull();
    expect(container.querySelector("main [class*='min-h-screen']")).toBeNull();
  });

  it("shows the product in the hero: a readable answer with citations, hidden from assistive tech", () => {
    render(<Home />);
    const hero = screen.getByRole("region", { name: "Introduction" });

    const preview = within(hero).getByTestId("product-preview");

    expect(preview.getAttribute("aria-hidden")).toBe("true");
    expect(preview.textContent).toContain("Land within 90 seconds");
    expect(preview.textContent).toContain("runbook-battery-fault.txt");
  });

  it("links the repository from the hero as View the Repo, with the GitHub mark", () => {
    render(<Home />);
    const hero = screen.getByRole("region", { name: "Introduction" });

    const link = within(hero).getByRole("link", { name: "View the Repo" });

    expect(link.getAttribute("href")).toBe("https://github.com/iamathulm/provenance");
    expect(link.querySelector("svg[aria-hidden='true']")).not.toBeNull();
    expect(screen.queryByText("Read the code")).toBeNull();
  });

  it("ends with the name alone and the same repo button", () => {
    render(<Home />);
    const footer = screen.getByRole("contentinfo");

    const link = within(footer).getByRole("link", { name: "View the Repo" });

    expect(within(footer).getByText("Provenance")).toBeDefined();
    expect(footer.textContent).not.toContain("free tiers");
    expect(link.getAttribute("href")).toBe("https://github.com/iamathulm/provenance");
    expect(link.querySelector("svg[aria-hidden='true']")).not.toBeNull();
  });

  it("changes the background from one section to the next", () => {
    const { container } = render(<Home />);
    const sections = [...container.querySelectorAll("main > section")];
    const surface = (el: Element) => el.className.split(" ").find((name) => /^bg-(brand|canvas|surface-bone|surface-sand|surface-dark)$/.test(name))?.slice(3);

    expect(sections.map(surface)).toEqual(["brand", "canvas", "surface-bone", "surface-sand", "surface-dark"]);
  });

  it("keeps one orange element on the page", () => {
    const { container } = render(<Home />);

    expect(container.querySelectorAll(".bg-brand")).toHaveLength(1);
  });

  it("summarises the measured results in plain words, from the report's numbers", () => {
    render(<Home />);
    const results = screen.getByRole("region", { name: "Measured on the test split" });

    expect(results.textContent).toContain("Recall@5 is 0.81–0.92");
    expect(results.textContent).toContain("Every unanswerable test question was declined (5 in all)");
    expect(results.textContent).toContain("0.82 for the company files and 0.95 for the papers");
    expect(results.textContent).not.toMatch(/always declined|every time/);
    expect(within(results).getAllByRole("row")).toHaveLength(5); // header + four measures
  });

  it("states the free-tier trade-offs compactly, with the scale-up link", () => {
    render(<Home />);
    const strip = screen.getByRole("region", { name: "Built on free tiers" });

    expect(within(strip).getAllByRole("listitem")).toHaveLength(4);
    expect(strip.textContent).toContain("12–30 seconds");
    expect(strip.textContent).toContain("1–3 seconds"); // docs/load-report.md, live after P9
    expect(within(strip).getByRole("link", { name: "What changes at scale" }).getAttribute("href")).toContain(
      "#free-tier-trade-offs-and-what-changes-at-scale",
    );
  });

  it("does not call the demo account private, and points to Docker for private files", () => {
    render(<Home />);
    const close = screen.getByRole("region", { name: "Ask the demo documents a question" });

    expect(close.textContent).not.toMatch(/private workspace/i);
    expect(close.textContent).toContain("shared with everyone");
    expect(within(close).getByRole("link", { name: "Run it with Docker" }).getAttribute("href")).toContain(
      "#run-it-with-docker",
    );
  });

  it("keeps colours in tokens", () => {
    const source = readFileSync(join(__dirname, "page.tsx"), "utf8");

    expect(source).not.toMatch(/#[0-9a-f]{3,8}\b/i);
  });

  it("draws the calm particle field behind the hero, hidden from assistive tech", async () => {
    render(<Home />);
    const hero = screen.getByRole("region", { name: "Introduction" });

    const field = await within(hero).findByTestId("particles");
    expect(field.closest("[aria-hidden=true]")).not.toBeNull();
    expect(field.getAttribute("data-field")).toBe("true"); // spread across the hero, not a ball in its middle
  });

  it("reveals section headings and bodies as they scroll in", () => {
    render(<Home />);

    for (const name of ["How a question is answered", "Measured on the test split", "Built on free tiers"]) {
      expect(screen.getByRole("heading", { level: 2, name })).toBeDefined();
    }
    expect(document.querySelectorAll("[data-reveal]").length).toBeGreaterThanOrEqual(3);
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
