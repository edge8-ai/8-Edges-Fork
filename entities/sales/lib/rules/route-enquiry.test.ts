import { describe, expect, it } from "vitest";
import { askedForTakes, holderTakes, lastTurn, routeEnquiry, type Rotas, type TurnOpportunity } from "./route-enquiry";

// Who a new opportunity goes to: each kind's to the next person in turn on its
// own rota, skipping anyone away.

const ROTAS: Rotas = {
  care: { people: ["care-a", "care-b", "care-c"], last: null },
  fit: { people: ["fit-a", "fit-b"], last: null },
};

describe("routeEnquiry", () => {
  it("gives the first one of a kind to the first person on its rota", () => {
    expect(routeEnquiry("care", ROTAS, [])).toBe("care-a");
    expect(routeEnquiry("fit", ROTAS, [])).toBe("fit-a");
  });

  it("gives the next one to whoever follows the last person, and wraps round", () => {
    expect(routeEnquiry("care", { ...ROTAS, care: { ...ROTAS.care, last: "care-a" } }, [])).toBe("care-b");
    expect(routeEnquiry("care", { ...ROTAS, care: { ...ROTAS.care, last: "care-c" } }, [])).toBe("care-a");
  });

  it("keeps the kinds' turns apart", () => {
    const rotas: Rotas = { care: { people: ["care-a", "care-b"], last: "care-a" }, fit: { people: ["fit-a", "fit-b"], last: "fit-b" } };
    expect(routeEnquiry("care", rotas, [])).toBe("care-b");
    expect(routeEnquiry("fit", rotas, [])).toBe("fit-a");
  });

  it("routes past someone who is away", () => {
    const rotas: Rotas = { ...ROTAS, care: { ...ROTAS.care, last: "care-a" } };
    expect(routeEnquiry("care", rotas, ["care-b"])).toBe("care-c");
    expect(routeEnquiry("care", rotas, ["care-b", "care-c"])).toBe("care-a");
  });

  it("starts from the top when the last person has left the rota", () => {
    expect(routeEnquiry("care", { ...ROTAS, care: { ...ROTAS.care, last: "someone-who-left" } }, [])).toBe("care-a");
  });

  it("returns nobody when the rota is empty or missing, or everyone on it is away", () => {
    expect(routeEnquiry("fit", { ...ROTAS, fit: { people: [], last: null } }, [])).toBeNull();
    expect(routeEnquiry("repairs", ROTAS, [])).toBeNull();
    expect(routeEnquiry("fit", ROTAS, ["fit-a", "fit-b"])).toBeNull();
  });
});

describe("routeEnquiry to the person the company chose", () => {
  const rotas: Rotas = { ...ROTAS, care: { ...ROTAS.care, last: "care-a" } };

  it("gives every one of the kind to them, whoever had the last one", () => {
    expect(routeEnquiry("care", rotas, [], "care-c")).toBe("care-c");
    expect(routeEnquiry("fit", ROTAS, [], null)).toBe("fit-a");
  });

  it("falls back to the turn order while they are away, or no longer on the rota", () => {
    expect(routeEnquiry("care", rotas, ["care-c"], "care-c")).toBe("care-b");
    expect(routeEnquiry("care", rotas, [], "fit-a")).toBe("care-b");
  });
});

describe("holderTakes", () => {
  it("gives a new one to the holder, whatever its kind", () => {
    expect(holderTakes("fit-b", ROTAS, [])).toBe("fit-b");
    expect(holderTakes("care-c", ROTAS, [])).toBe("care-c");
  });

  it("leaves it to the usual order when nobody holds it, the holder is away, or they are on no rota", () => {
    expect(holderTakes(null, ROTAS, [])).toBeNull();
    expect(holderTakes("fit-b", ROTAS, ["fit-b"])).toBeNull();
    expect(holderTakes("someone-who-left", ROTAS, [])).toBeNull();
  });
});

describe("askedForTakes", () => {
  it("gives it to the person the customer asked for, while they are on the kind's rota and in", () => {
    expect(askedForTakes("fit-b", "fit", ROTAS, [])).toBe("fit-b");
  });

  it("leaves it to the usual order when nobody was asked for, they are away, or not on that rota", () => {
    expect(askedForTakes(null, "fit", ROTAS, [])).toBeNull();
    expect(askedForTakes("fit-b", "fit", ROTAS, ["fit-b"])).toBeNull();
    expect(askedForTakes("care-a", "fit", ROTAS, [])).toBeNull();
    expect(askedForTakes("fit-b", "repairs", ROTAS, [])).toBeNull();
  });
});

describe("lastTurn", () => {
  const at = (day: string) => `2026-11-${day}T01:00:00+00:00`;
  const one = (ownerId: string, kind: string, subjectId: string, created: string, closed: string | null = null): TurnOpportunity => ({
    id: `${ownerId}-${subjectId}-${created}`,
    ownerId,
    kind,
    subjectId,
    createdAt: at(created),
    closedAt: closed === null ? null : at(closed),
  });

  it("is whoever holds the newest one of the kind, of the people on the rota", () => {
    const all = [one("fit-b", "fit", "s2", "20"), one("care-a", "care", "s3", "19"), one("fit-a", "fit", "s1", "18")];
    expect(lastTurn("fit", ["fit-a", "fit-b"], all)).toBe("fit-b");
    expect(lastTurn("care", ["care-a", "care-b"], all)).toBe("care-a");
    expect(lastTurn("fit", ["fit-a"], all)).toBe("fit-a");
  });

  it("leaves out one that went to the holder of an open one on its subject, so nobody loses a turn", () => {
    const all = [one("fit-b", "fit", "s2", "21"), one("fit-a", "fit", "s1", "20"), one("fit-b", "fit", "s2", "10")];
    expect(lastTurn("fit", ["fit-a", "fit-b"], all)).toBe("fit-a");
  });

  it("leaves out one that went to the person the customer asked for, so nobody is skipped", () => {
    const asked = one("fit-d", "fit", "s4", "21");
    const all = [asked, one("fit-a", "fit", "s1", "20")];
    const people = ["fit-a", "fit-b", "fit-c", "fit-d"];
    expect(lastTurn("fit", people, all, new Map([[asked.id, "fit-d"]]))).toBe("fit-a");
    expect(lastTurn("fit", people, all)).toBe("fit-d");
  });

  it("counts one the person asked for did not take, as it went by the usual order", () => {
    const went = one("fit-b", "fit", "s4", "21");
    expect(lastTurn("fit", ["fit-a", "fit-b", "fit-d"], [went, one("fit-a", "fit", "s1", "20")], new Map([[went.id, "fit-d"]]))).toBe("fit-b");
  });

  it("counts one whose earlier opportunity on the subject had closed before it came in", () => {
    const all = [one("fit-b", "fit", "s2", "21"), one("fit-a", "fit", "s1", "20"), one("fit-b", "fit", "s2", "10", "15")];
    expect(lastTurn("fit", ["fit-a", "fit-b"], all)).toBe("fit-b");
  });

  it("is nobody when none of the kind is held by someone on the rota", () => {
    expect(lastTurn("fit", ["fit-a"], [one("care-a", "care", "s1", "20")])).toBeNull();
  });
});
