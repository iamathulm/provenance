import { describe, expect, it } from "vitest";

import { sampleCloud } from "./Particles";

/** A small deterministic generator, so the distribution checks do not flake. */
function lcg(seed: number) {
  let state = seed;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 4294967296;
  };
}

const draw = (field: boolean) => {
  const next = lcg(7);
  return Array.from({ length: 2000 }, () => sampleCloud(next, field));
};

describe("sampleCloud", () => {
  it("keeps a ball by default: every point inside the unit sphere, few near the sides", () => {
    const points = draw(false);

    expect(points.every(([x, y, z]) => x * x + y * y + z * z <= 1)).toBe(true);
    expect(points.filter(([x]) => Math.abs(x) > 0.7).length / points.length).toBeLessThan(0.2);
  });

  it("fills a box in field mode, so the particles reach the sides of a wide hero", () => {
    const points = draw(true);

    expect(points.every((p) => p.every((v) => v >= -1 && v <= 1))).toBe(true);
    expect(points.filter(([x]) => Math.abs(x) > 0.7).length / points.length).toBeGreaterThan(0.25);
  });
});
