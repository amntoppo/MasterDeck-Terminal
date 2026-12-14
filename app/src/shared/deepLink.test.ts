import { describe, expect, it } from "vitest";
import {
  deepLinkArg,
  findLinkedSession,
  parseDeepLink,
  sessionLink,
  endedCandidates,
  resumeName,
} from "./deepLink";

describe("parseDeepLink", () => {
  it("reads the forms a link can take", () => {
    expect(parseDeepLink("masterdeck://session/ab12cd34")).toEqual({
      kind: "session",
      id: "ab12cd34",
    });
    expect(parseDeepLink("masterdeck://session/ab12cd34/")).toEqual({
      kind: "session",
      id: "ab12cd34",
    });
    expect(parseDeepLink("masterdeck:session/ab12cd34")).toEqual({
      kind: "session",
      id: "ab12cd34",
    });
    expect(parseDeepLink("masterdeck://session?id=ab12cd34")).toEqual({
      kind: "session",
      id: "ab12cd34",
    });
    expect(parseDeepLink("MasterDeck://session/fix%20login")).toEqual({
      kind: "session",
      id: "fix login",
    });
  });

  it("refuses anything else", () => {
    for (const bad of [
      "",
      "https://masterdeck.dev/session/x",
      "masterdeck://board/x",
      "masterdeck://session",
      "masterdeck://session/",
      "masterdeck://session/a/b",
      "masterdeck://session/%0a",
      "masterdeck://session/%E0%A4%A",
      "masterdeck://session/..%2Fetc",
      "not a url",
      `masterdeck://session/${"x".repeat(1200)}`,
    ])
      expect(parseDeepLink(bad), bad).toBeNull();
  });

  it("round-trips the link Copy link writes", () => {
    expect(parseDeepLink(sessionLink({ key: "ab12cd34" }))?.id).toBe("ab12cd34");
  });
});

describe("findLinkedSession", () => {
  const sessions = [
    { key: "aaaa1111", bgId: "aaaa1111", sessionId: "11111111-uuid-a", name: "fix-login" },
    { key: "bbbb2222", bgId: "bbbb2222", sessionId: "22222222-uuid-b", name: "Docs" },
    { key: "33333333-uuid-c", bgId: null, sessionId: "33333333-uuid-c", name: "docs" },
  ];
  const find = (id: string) => findLinkedSession(sessions, id)?.key ?? null;

  it("matches exact ids first", () => {
    expect(find("aaaa1111")).toBe("aaaa1111");
    expect(find("22222222-uuid-b")).toBe("bbbb2222");
    expect(find("33333333-uuid-c")).toBe("33333333-uuid-c");
  });
  it("matches a unique prefix of 8 or more characters", () => {
    expect(find("11111111")).toBe("aaaa1111");
    expect(find("1111111")).toBeNull();
  });
  it("matches a unique name, case ignored", () => {
    expect(find("FIX-LOGIN")).toBe("aaaa1111");
    expect(find("docs")).toBeNull(); // two sessions share it
    expect(find("nope")).toBeNull();
  });
});

describe("deepLinkArg", () => {
  it("finds the link among Windows' arguments", () => {
    expect(
      deepLinkArg(["C:\\MasterDeck.exe", "--flag", "masterdeck://session/x"]),
    ).toBe("masterdeck://session/x");
    expect(deepLinkArg(["MasterDeck.exe"])).toBeNull();
  });
});

describe("endedCandidates", () => {
  const history = { abcd1234: ["abcd1234-old", "ffff0000-new"] };
  it("takes a recorded background id's every session id", () => {
    expect(endedCandidates("abcd1234", history, ["abcd1234-old"])).toEqual([
      "abcd1234-old",
      "ffff0000-new",
    ]);
  });
  it("takes a session id's whole group", () => {
    expect(endedCandidates("ffff0000-new", history, [])).toEqual([
      "abcd1234-old",
      "ffff0000-new",
    ]);
  });
  it("takes an exact id or one unique prefix, never an ambiguous one", () => {
    expect(endedCandidates("9999aaaa-x", {}, ["9999aaaa-x"])).toEqual(["9999aaaa-x"]);
    expect(endedCandidates("9999aaaa", {}, ["9999aaaa-x"])).toEqual(["9999aaaa-x"]);
    expect(endedCandidates("9999aaaa", {}, ["9999aaaa-x", "9999aaaa-y"])).toBeNull();
    expect(endedCandidates("fix-login", {}, [])).toBeNull();
  });
});

describe("resumeName", () => {
  it("keeps what claude -n takes", () => {
    expect(resumeName({ title: "Fix: login (v2)" })).toBe("Fix login v2");
    expect(resumeName({ title: null })).toBe("resumed");
  });
});
