import { describe, test, expect } from "@jest/globals";
import {
  subpageName,
  isKept,
  selectCandidates,
  relevantEmbedders,
  parseArgs,
  computeInUse,
} from "../../src/scripts/dargaSubpagesLib.js";

describe("subpageName", () => {
  test("returns the subpage part for template and talk titles", () => {
    expect(subpageName("תבנית:דרגה/סרן")).toBe("סרן");
    expect(subpageName("שיחת תבנית:דרגה/קישור/סרן")).toBe("קישור/סרן");
  });
  test("returns null for the template itself and other templates", () => {
    expect(subpageName("תבנית:דרגה")).toBeNull();
    expect(subpageName("תבנית:דרגות/סרן")).toBeNull();
  });
});

describe("isKept", () => {
  test("keeps the three default subpages exactly", () => {
    expect(isKept("תבנית:דרגה/קבצים")).toBe(true);
    expect(isKept("תבנית:דרגה/קישורים")).toBe(true);
    expect(isKept("תבנית:דרגה/רשימת הדרגות")).toBe(true);
  });
  test("does not keep look-alike names", () => {
    expect(isKept("תבנית:דרגה/קישור/סרן")).toBe(false);
    expect(isKept("תבנית:דרגה/קבצים ישנים")).toBe(false);
  });
  test("keeps subpages of a kept page and extra prefixes", () => {
    expect(isKept("תבנית:דרגה/קישורים/ארכיון")).toBe(true);
    expect(isKept("תבנית:דרגה/קישור/סרן", { keepPrefixes: ["קישור/"] })).toBe(true);
  });
  test("never selects a title that is not a subpage", () => {
    expect(isKept("תבנית:דרגה")).toBe(true);
  });
});

describe("selectCandidates", () => {
  test("splits pages into candidates and kept", () => {
    const { candidates, kept } = selectCandidates([
      { title: "תבנית:דרגה/סרן" },
      { title: "תבנית:דרגה/קבצים" },
    ]);
    expect(candidates.map((p) => p.title)).toEqual(["תבנית:דרגה/סרן"]);
    expect(kept.map((p) => p.title)).toEqual(["תבנית:דרגה/קבצים"]);
  });
});

describe("relevantEmbedders", () => {
  test("ignores other candidate subpages but counts articles and kept pages", () => {
    const candidates = new Set(["תבנית:דרגה/סרן", "תבנית:דרגה/רב-סרן"]);
    const result = relevantEmbedders(
      [
        { title: "תבנית:דרגה/רב-סרן" },
        { title: "תבנית:דרגה/רשימת הדרגות" },
        { title: "משה דיין" },
      ],
      candidates
    );
    expect(result.map((e) => e.title)).toEqual(["תבנית:דרגה/רשימת הדרגות", "משה דיין"]);
  });
});

describe("parseArgs", () => {
  test("parses flags, values and repeated keys", () => {
    expect(
      parseArgs(["--execute", "--delay", "500", "--reason=ניקוי", "--keep", "א", "--keep", "ב"])
    ).toEqual({ execute: true, delay: "500", reason: "ניקוי", keep: ["א", "ב"] });
  });
});

describe("computeInUse", () => {
  test("marks pages used from outside, and pages used by those, as in use", () => {
    const usage = new Map([
      ["תבנית:דרגה/א", [{ title: "משה דיין" }]],
      ["תבנית:דרגה/ב", [{ title: "תבנית:דרגה/א" }]],
      ["תבנית:דרגה/ג", [{ title: "תבנית:דרגה/ד" }]],
      ["תבנית:דרגה/ד", []],
    ]);
    const inUse = computeInUse(usage);
    expect([...inUse.keys()].sort()).toEqual(["תבנית:דרגה/א", "תבנית:דרגה/ב"]);
    expect(inUse.get("תבנית:דרגה/ב")).toEqual(["תבנית:דרגה/א"]);
  });
});
