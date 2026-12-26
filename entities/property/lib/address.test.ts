import { describe, expect, it } from "vitest";
import { placeOf, suburbOf } from "./address";

// Invented addresses.
describe("placeOf and suburbOf", () => {
  it("reads an address kept in capitals in title case, and leaves mixed case as typed", () => {
    expect(suburbOf("9 EXAMPLE WAY, SOUTH SAMPLETON VIC 3000")).toBe("South Sampleton");
    expect(placeOf("9 EXAMPLE WAY, SOUTH SAMPLETON VIC 3000")).toBe("9 Example Way, South Sampleton");
    expect(placeOf("20A EXAMPLE ST, D'ARCTON VIC 3000")).toBe("20A Example St, D'Arcton");
    expect(placeOf("3 Example Rd, McSampleton VIC 3000")).toBe("3 Example Rd, McSampleton");
    expect(placeOf("1 EXAMPLE RD, ST CLARE'S VIC 3000")).toBe("1 Example Rd, St Clare's");
    expect(placeOf("20AB EXAMPLE ST, SAMPLETON NSW 2000")).toBe("20AB Example St, Sampleton");
  });

  it("leaves out the state and the postcode, in any form they come in", () => {
    expect(suburbOf("1 EXAMPLE RD, SAINT CLARE'S VIC")).toBe("Saint Clare's");
    expect(suburbOf("1 Example St, Sampleton 1010")).toBe("Sampleton");
    expect(suburbOf("1 Example St, North Sampleton NY 10001")).toBe("North Sampleton");
  });

  it("keeps a unit's own part, and copes with a stray comma, a suburb alone and no address", () => {
    expect(placeOf("Unit 3, 9 Example St, Sampleton VIC 3000")).toBe("Unit 3, 9 Example St, Sampleton");
    expect(placeOf("9 Example St, Sampleton VIC 3000,")).toBe("9 Example St, Sampleton");
    expect(placeOf("Sampleton VIC 3000")).toBe("Sampleton");
    expect(placeOf(null)).toBe("No property");
  });
});
