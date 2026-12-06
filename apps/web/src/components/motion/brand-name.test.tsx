import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { BrandName } from "./brand-name";

describe("BrandName", () => {
  it("is the word Provenance, readable as text", () => {
    render(<BrandName />);

    expect(screen.getByText("Provenance")).toBeDefined();
  });

  it("paints its gradient from design tokens only", () => {
    const { container } = render(<BrandName />);
    const gradient = (container.firstElementChild as HTMLElement).style.getPropertyValue("--gt-gradient");

    expect(gradient).toContain("var(--color-ink)");
    expect(gradient).not.toMatch(/#[0-9a-f]{3,8}\b/i);
  });

  it("takes its orange from the link token, which stays readable on the dark canvas", () => {
    // --color-primary is 2.9:1 on the dark canvas, under the 3:1 bold display text needs;
    // --color-link is the same orange in light and a lighter one (8:1) in dark.
    const { container } = render(<BrandName />);
    const gradient = (container.firstElementChild as HTMLElement).style.getPropertyValue("--gt-gradient");

    expect(gradient).toContain("var(--color-link)");
    expect(gradient).not.toContain("var(--color-primary)");
  });
});
