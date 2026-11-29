import { render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { BarChart } from "./charts";

const ROWS = [
  { label: "Nov 27", value: 3 },
  { label: "Nov 28", value: 0 },
  { label: "Nov 29", value: 6 },
];

describe("BarChart", () => {
  it("says day, not days, for a single day", () => {
    render(<BarChart title="Questions per day" rows={[{ label: "Nov 29", value: 2 }]} unit="questions" />);

    expect(screen.getByRole("img", { name: "Questions per day: 2 questions over 1 day, peak 2 on Nov 29" })).toBeDefined();
  });

  it("is an image with a summary, plus a table with the same numbers", () => {
    render(<BarChart title="Questions per day" rows={ROWS} unit="questions" />);

    const image = screen.getByRole("img", { name: "Questions per day: 9 questions over 3 days, peak 6 on Nov 29" });
    expect(image.querySelectorAll("rect[data-bar]")).toHaveLength(3);
    const table = screen.getByRole("table", { name: "Questions per day" });
    expect(within(table).getAllByRole("row").map((r) => r.textContent)).toEqual([
      "DayQuestions",
      "Nov 273",
      "Nov 280",
      "Nov 296",
    ]);
  });

  it("gives each bar a hover title and scales the tallest bar to the plot", () => {
    render(<BarChart title="Questions per day" rows={ROWS} unit="questions" />);
    const bars = [...document.querySelectorAll("rect[data-bar]")];

    expect(bars.map((b) => b.querySelector("title")?.textContent)).toEqual([
      "Nov 27: 3 questions",
      "Nov 28: 0 questions",
      "Nov 29: 6 questions",
    ]);
    const heights = bars.map((b) => Number(b.getAttribute("height")));
    expect(Math.max(...heights)).toBe(heights[2]);
    expect(heights[1]).toBe(0);
  });
});
