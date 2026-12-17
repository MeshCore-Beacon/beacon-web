import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";

// The shell is one viewport tall and each pane scrolls itself; an overflowing overlay must not scroll the page.
describe("page scroll", () => {
  it("never lets the document itself scroll or overscroll", () => {
    const css = readFileSync("src/index.css", "utf8");
    const rule = css.match(/html, body, #root \{([^}]*)\}/)?.[1] ?? "";
    expect(rule).toContain("overflow-hidden");
    expect(rule).toContain("overscroll-none");
  });
});
