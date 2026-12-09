import { describe, expect, it } from "vitest";

import { citedOrder, parseAnswer } from "./answer-blocks";

describe("parseAnswer", () => {
  it("reads prose as paragraphs, joining soft-wrapped lines", () => {
    expect(parseAnswer("One [S1].\n\nTwo\nlines [S1].")).toEqual([
      { type: "paragraph", text: "One [S1]." },
      { type: "paragraph", text: "Two lines [S1]." },
    ]);
  });

  it("reads bullet and numbered lists as separate lists", () => {
    expect(parseAnswer("- Alpha [S1]\n- Beta [S2]\n\n1. First [S1]\n2. Second [S2]")).toEqual([
      { type: "list", ordered: false, items: ["Alpha [S1]", "Beta [S2]"] },
      { type: "list", ordered: true, items: ["First [S1]", "Second [S2]"] },
    ]);
  });

  it("reads a pipe table with its header", () => {
    expect(parseAnswer("| Name | Value |\n| --- | --- |\n| A | 1 [S1] |\n| B | 2 [S2] |")).toEqual([
      {
        type: "table",
        header: ["Name", "Value"],
        rows: [
          ["A", "1 [S1]"],
          ["B", "2 [S2]"],
        ],
      },
    ]);
  });

  it("keeps a paragraph before a table and after a list apart", () => {
    const blocks = parseAnswer("Intro [S1].\n\n| A | B |\n| --- | --- |\n| 1 [S1] | 2 [S1] |\n\nOutro [S1].");

    expect(blocks.map((b) => b.type)).toEqual(["paragraph", "table", "paragraph"]);
  });

  it("shows a half-streamed table as the text it has, without crashing", () => {
    expect(parseAnswer("| Name | Value |\n| --")).toEqual([{ type: "paragraph", text: "| Name | Value | | --" }]);
    expect(parseAnswer("| Name | Value |\n| --- | --- |")).toEqual([
      { type: "table", header: ["Name", "Value"], rows: [] },
    ]);
    expect(parseAnswer("")).toEqual([]);
  });

  it("reads a plus sign as a bullet and joins an indented line to its item", () => {
    expect(parseAnswer("+ Alpha [S1]\n  goes on [S1]\n+ Beta [S2]")).toEqual([
      { type: "list", ordered: false, items: ["Alpha [S1] goes on [S1]", "Beta [S2]"] },
    ]);
  });

  it("does not take a list number for an item without text", () => {
    expect(parseAnswer("1.")).toEqual([{ type: "paragraph", text: "1." }]);
  });
});

describe("citedOrder", () => {
  it("lists source ids in the order they first appear, once each, groups included", () => {
    expect(citedOrder("A [S2]. B [S1][S2]. C [S3, S1].")).toEqual(["S2", "S1", "S3"]);
  });
});
