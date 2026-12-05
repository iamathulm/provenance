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
    expect(gradient).toContain("var(--color-primary)");
    expect(gradient).not.toMatch(/#[0-9a-f]{3,8}\b/i);
  });
});
