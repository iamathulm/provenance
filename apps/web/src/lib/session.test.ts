import { describe, expect, it } from "vitest";

import { safeNext } from "./session";

describe("safeNext", () => {
  it("keeps a path on this site, with its query and hash", () => {
    expect(safeNext("/w/abc/documents?tab=ready#top")).toBe("/w/abc/documents?tab=ready#top");
  });

  it.each([
    "//evil.example",
    "/\\evil.example",
    "https://evil.example",
    // Dot segments resolve to a path that starts with "//", which a browser reads as another host.
    "/.//evil.example",
    "/..//evil.example",
    "/a/..//evil.example",
    "/%2e//evil.example",
    "/./\\evil.example",
  ])("sends %s to the workspaces page instead", (next) => {
    expect(safeNext(next)).toBe("/workspaces");
  });
});
