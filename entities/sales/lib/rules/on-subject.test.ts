import { describe, expect, it } from "vitest";
import { PROFILE } from "../__fixtures__/profile";
import { openOnSubject, returningOnSubject } from "./on-subject";

const one = (id: string, subjectId: string, stage: string, kind = "fit") => ({ id, subjectId, kind, stage: { key: stage } });
const ids = (found: Map<string, { id: string }>) => Object.fromEntries([...found].map(([subject, o]) => [subject, o.id]));

describe("openOnSubject", () => {
  it("is the newest open one, whatever its kind", () => {
    const rows = [one("c", "s1", "lost"), one("b", "s1", "quoted", "care"), one("a", "s1", "new"), one("d", "s2", "ordered")];
    expect(ids(openOnSubject(rows, PROFILE))).toEqual({ s1: "b" });
  });
});

describe("returningOnSubject", () => {
  it("is the newest one when it was lost or finished", () => {
    const rows = [one("b", "s1", "lost"), one("a", "s1", "fitted"), one("c", "s2", "fitted"), one("d", "s3", "ordered", "care")];
    expect(ids(returningOnSubject(rows, PROFILE))).toEqual({ s1: "b", s2: "c", s3: "d" });
  });

  it("is nothing while one on the subject is open, even an older one", () => {
    expect(ids(returningOnSubject([one("b", "s1", "lost"), one("a", "s1", "survey")], PROFILE))).toEqual({});
  });

  it("is nothing while the newest is won and still being delivered", () => {
    expect(ids(returningOnSubject([one("b", "s1", "ordered"), one("a", "s1", "lost")], PROFILE))).toEqual({});
  });
});
