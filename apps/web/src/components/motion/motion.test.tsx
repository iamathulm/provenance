import { render, screen } from "@testing-library/react";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

const props: Record<string, Record<string, unknown>> = {};
function capture(name: string) {
  return function Fake(p: Record<string, unknown> & { children?: ReactNode }) {
    props[name] = p;
    const Tag = (p.as as "button" | undefined) ?? "div";
    const { children, as: _as, ...rest } = p;
    void _as;
    const domSafe = Object.fromEntries(
      Object.entries(rest).filter(([k]) => k === "className" || k === "disabled" || k.startsWith("aria-") || k === "type" || k === "onClick"),
    );
    return <Tag data-kit={name} {...domSafe}>{children}</Tag>;
  };
}
vi.mock("@/components/bits/ClickSpark", () => ({ default: capture("ClickSpark") }));
vi.mock("@/components/bits/StarBorder", () => ({ default: capture("StarBorder") }));
vi.mock("@/components/bits/Particles", () => ({ default: capture("Particles") }));
vi.mock("@/components/bits/ScrollReveal", () => ({ default: capture("ScrollReveal") }));
vi.mock("@/components/bits/AnimatedContent", () => ({ default: capture("AnimatedContent") }));
vi.mock("@/components/bits/MagicBento", () => ({ default: capture("MagicBento") }));

import { ParticlesField } from "./particles-field";
import { useReducedMotion } from "./reduced-motion";
import { Reveal, RevealHeading } from "./reveal";
import { Bento } from "./bento";
import { SparkLayer } from "./spark";
import { StarButton } from "./star-button";

function mockReducedMotion(reduce: boolean) {
  vi.stubGlobal("matchMedia", (query: string) => ({
    matches: reduce && query.includes("reduce"),
    media: query,
    addEventListener: () => {},
    removeEventListener: () => {},
  }));
}

function Probe() {
  return <p>{useReducedMotion() ? "reduce" : "full"}</p>;
}

afterEach(() => {
  vi.unstubAllGlobals();
  for (const key of Object.keys(props)) delete props[key];
});

describe("motion wrappers", () => {
  it("reads the reduced-motion preference", () => {
    mockReducedMotion(true);
    render(<Probe />);

    expect(screen.getByText("reduce")).toBeDefined();
  });

  it("sparks only on buttons, in the button's own colour, and not at all under reduced motion", () => {
    mockReducedMotion(false);
    const { unmount } = render(<SparkLayer>app</SparkLayer>);
    expect(props.ClickSpark).toMatchObject({ targets: expect.stringContaining("button"), sparkColor: "currentColor", glow: 0, disabled: false });
    unmount();

    mockReducedMotion(true);
    render(<SparkLayer>app</SparkLayer>);
    expect(props.ClickSpark.disabled).toBe(true);
  });

  it("circles the star at all times, laps on hover, without glow, and keeps the button's name and busy state", () => {
    mockReducedMotion(false);
    render(
      <StarButton tone="primary" busy>
        Ask
      </StarButton>,
    );

    expect(props.StarBorder).toMatchObject({ hover: "lap", glow: 0, sparkle: false, stars: 1 });
    expect(props.StarBorder.thickness as number).toBeGreaterThanOrEqual(1.5);
    const button = screen.getByRole("button", { name: "Ask" });
    expect(button.getAttribute("aria-busy")).toBe("true");
    expect(button.hasAttribute("disabled")).toBe(true);
  });

  it("keeps the star hidden at rest under reduced motion", () => {
    mockReducedMotion(true);
    render(<StarButton tone="primary">Ask</StarButton>);

    // "lap" would park a still star on the outline; "reveal" hides it until hover or focus, and the
    // kit already stops its travel under reduce.
    expect(props.StarBorder.hover).toBe("reveal");
  });

  it("gives bento tiles room for wrapped figures", () => {
    mockReducedMotion(false);
    render(<Bento cells={[{ id: "a", content: "x" }]} />);

    expect(props.MagicBento.rowHeight as number).toBeGreaterThanOrEqual(150);
  });

  it("keeps the particle field visible behind the hero and hidden from assistive tech", () => {
    mockReducedMotion(false);
    const { container } = render(<ParticlesField />);

    expect(container.firstElementChild?.getAttribute("aria-hidden")).toBe("true");
    expect(props.Particles).toMatchObject({ glow: 0, connections: false, moveParticlesOnHover: false, clickBurst: false });
    expect(props.Particles.particleCount as number).toBeGreaterThanOrEqual(100);
    expect(props.Particles.opacity as number).toBeGreaterThanOrEqual(0.6); // 0.25 on orange read as nothing
  });

  it("replays heading and section reveals with the scroll, without tilt", () => {
    mockReducedMotion(false);
    render(
      <>
        <RevealHeading className="text-ink">How a question is answered</RevealHeading>
        <Reveal>
          <p>Body</p>
        </Reveal>
      </>,
    );

    expect(props.ScrollReveal).toMatchObject({ mode: "scrub", effect: "rise", children: "How a question is answered" });
    expect(props.ScrollReveal.baseOffset as number).toBeGreaterThanOrEqual(24);
    expect(props.ScrollReveal.baseRotation).toBe(0); // the kit tilts headings 3 degrees by default
    expect(props.ScrollReveal.textClassName).toContain("[font-size:inherit]!"); // beat the kit clamp, keep the design type scale
    expect(props.AnimatedContent).toMatchObject({ once: false, tilt: 0, rotate: 0, blur: 0, distance: 60 });
    expect(screen.getByText("Body")).toBeDefined();
  });

  it("keeps colours in tokens in the wrappers, and Hugeicons out of the kit", () => {
    const motionDir = __dirname;
    for (const file of readdirSync(motionDir).filter((f) => f.endsWith(".tsx") && !f.endsWith(".test.tsx"))) {
      expect(readFileSync(join(motionDir, file), "utf8")).not.toMatch(/#[0-9a-f]{3,8}\b/i);
    }
    const bits = join(motionDir, "..", "bits");
    for (const file of readdirSync(bits)) {
      expect(readFileSync(join(bits, file), "utf8")).not.toContain("@hugeicons");
    }
  });
});
