import { describe, expect, it } from "vitest";
import { dealClients } from "./morning-lines";

describe("dealClients", () => {
  it("names each client once, with a count when it has several deals", () => {
    expect(dealClients(["Acme - Pilot (25 seats)", "Globex monthly engagement: reports, hiring", "Acme - Strategy"])).toBe("Acme (2), Globex monthly engagement");
  });

  it("folds clients past four", () => {
    expect(dealClients(["A - x", "B - x", "C - x", "D - x", "E - x", "F - x"])).toBe("A, B, C, D, and 2 more");
  });
});
