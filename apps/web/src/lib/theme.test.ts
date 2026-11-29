import { afterEach, describe, expect, it } from "vitest";

import { applyTheme, readTheme } from "./theme";
import { THEME_SCRIPT } from "./theme-script";

afterEach(() => {
  localStorage.clear();
  document.documentElement.removeAttribute("data-theme");
  document.documentElement.style.colorScheme = "";
});

describe("theme", () => {
  it("defaults to the system theme", () => {
    expect(readTheme()).toBe("system");
  });

  it("applies and remembers an explicit theme", () => {
    applyTheme("dark");

    expect(document.documentElement.dataset.theme).toBe("dark");
    expect(document.documentElement.style.colorScheme).toBe("dark");
    expect(readTheme()).toBe("dark");
  });

  it("hands control back to the system", () => {
    applyTheme("dark");
    applyTheme("system");

    expect(document.documentElement.hasAttribute("data-theme")).toBe(false);
    expect(readTheme()).toBe("system");
  });

  it("ignores a corrupted stored value", () => {
    localStorage.setItem("provenance-theme", "neon");

    expect(readTheme()).toBe("system");
  });

  it("applies the stored theme from the pre-paint script", () => {
    localStorage.setItem("provenance-theme", "light");

    new Function(THEME_SCRIPT)();

    expect(document.documentElement.dataset.theme).toBe("light");
  });
});
