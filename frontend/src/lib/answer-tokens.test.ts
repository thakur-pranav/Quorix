import { describe, expect, it } from "vitest";

import { tokenizeAnswer } from "./answer-tokens";

describe("tokenizeAnswer", () => {
  it("turns [n] markers into citations", () => {
    expect(tokenizeAnswer("Call your bank [2].")).toEqual([
      { kind: "text", text: "Call your bank " },
      { kind: "cite", n: 2 },
      { kind: "text", text: "." },
    ]);
  });

  it("accepts the full-width brackets gpt-oss writes, with or without a † locator", () => {
    // Seen on the deployed site: "…the new details 【5】." and the browsing style 【5†L1-L3】.
    expect(tokenizeAnswer("details 【5】 and 【12†L1-L3】")).toEqual([
      { kind: "text", text: "details " },
      { kind: "cite", n: 5 },
      { kind: "text", text: " and " },
      { kind: "cite", n: 12 },
    ]);
  });

  it("handles adjacent citations and bold", () => {
    expect(tokenizeAnswer("**Edit** the card [2][3]")).toEqual([
      { kind: "bold", text: "Edit" },
      { kind: "text", text: " the card " },
      { kind: "cite", n: 2 },
      { kind: "cite", n: 3 },
    ]);
  });

  it("leaves anything that isn't a citation as plain text (never HTML)", () => {
    for (const text of ["[a]", "[1234]", "[ 1 ]", "【x】", "<script>alert(1)</script>", "**unclosed"]) {
      expect(tokenizeAnswer(text)).toEqual([{ kind: "text", text }]);
    }
  });
});
