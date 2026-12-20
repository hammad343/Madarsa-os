import { describe, expect, it } from "vitest";
import {
  canExpenseFromFund,
  canTransfer,
  fundCanGoNegative,
  hasSufficientBalance,
  isMadrasaFund,
  isMasjidFund,
  isZakatFund,
  type ExpensePurpose,
  type FundCode,
} from "../fund-rules";

describe("isZakatFund", () => {
  it("zakat is the zakat fund", () => {
    expect(isZakatFund("zakat")).toBe(true);
  });

  it("every other fund is not zakat", () => {
    const others: FundCode[] = [
      "sadqa",
      "fitrana",
      "tameerat",
      "umoomi",
      "masjid_tameer",
      "masjid_umoomi",
      "masjid_sadqa",
    ];
    for (const code of others) expect(isZakatFund(code)).toBe(false);
  });
});

describe("isMadrasaFund / isMasjidFund", () => {
  it("madrasa funds are madrasa funds", () => {
    for (const code of ["zakat", "sadqa", "fitrana", "tameerat", "umoomi"] as FundCode[]) {
      expect(isMadrasaFund(code)).toBe(true);
      expect(isMasjidFund(code)).toBe(false);
    }
  });

  it("masjid funds are masjid funds", () => {
    for (const code of ["masjid_tameer", "masjid_umoomi", "masjid_sadqa"] as FundCode[]) {
      expect(isMasjidFund(code)).toBe(true);
      expect(isMadrasaFund(code)).toBe(false);
    }
  });
});

describe("canExpenseFromFund — zakat lock", () => {
  const rejected: ExpensePurpose[] = [
    "salary",
    "general-transfer",
    "masjid",
    "electricity",
    "construction",
    "general",
  ];
  for (const purpose of rejected) {
    it(`REJECTS zakat -> ${purpose}`, () => {
      const r = canExpenseFromFund("zakat", purpose);
      expect(r.allowed).toBe(false);
      expect(r.reason).toBeTruthy();
    });
  }

  it("ALLOWS zakat -> mustahiq student welfare", () => {
    expect(canExpenseFromFund("zakat", "student-welfare").allowed).toBe(true);
  });

  it("ALLOWS zakat -> mustahiq food/mess", () => {
    expect(canExpenseFromFund("zakat", "mustahiq-food").allowed).toBe(true);
  });

  it("ALLOWS zakat -> mustahiq fee waiver", () => {
    expect(canExpenseFromFund("zakat", "fee-waiver").allowed).toBe(true);
  });
});

describe("canExpenseFromFund — tameer (construction) fund", () => {
  it("REJECTS salary from Tameer fund", () => {
    const r = canExpenseFromFund("tameerat", "salary");
    expect(r.allowed).toBe(false);
  });

  it("REJECTS electricity from Tameer fund", () => {
    const r = canExpenseFromFund("tameerat", "electricity");
    expect(r.allowed).toBe(false);
  });

  it("REJECTS general spending from Tameer fund", () => {
    expect(canExpenseFromFund("tameerat", "general").allowed).toBe(false);
  });

  it("ALLOWS construction from Tameer fund", () => {
    expect(canExpenseFromFund("tameerat", "construction").allowed).toBe(true);
  });
});

describe("canExpenseFromFund — other funds", () => {
  it("ALLOWS salary from Umoomi fund", () => {
    expect(canExpenseFromFund("umoomi", "salary").allowed).toBe(true);
  });

  it("ALLOWS electricity from Umoomi fund", () => {
    expect(canExpenseFromFund("umoomi", "electricity").allowed).toBe(true);
  });

  it("ALLOWS salary from Sadqa fund", () => {
    expect(canExpenseFromFund("sadqa", "salary").allowed).toBe(true);
  });

  it("ALLOWS masjid salary from Masjid Umoomi fund", () => {
    expect(canExpenseFromFund("masjid_umoomi", "salary").allowed).toBe(true);
  });

  it("ALLOWS electricity from Masjid Umoomi fund", () => {
    expect(canExpenseFromFund("masjid_umoomi", "electricity").allowed).toBe(true);
  });

  it("ALLOWS construction from Masjid Tameer fund", () => {
    expect(canExpenseFromFund("masjid_tameer", "construction").allowed).toBe(true);
  });

  it("REJECTS salary from Masjid Tameer fund", () => {
    expect(canExpenseFromFund("masjid_tameer", "salary").allowed).toBe(false);
  });
});

describe("canTransfer", () => {
  it("REJECTS any transfer OUT of zakat", () => {
    for (const to of ["sadqa", "fitrana", "tameerat", "umoomi", "masjid_umoomi"] as FundCode[]) {
      const r = canTransfer("zakat", to);
      expect(r.allowed).toBe(false);
      expect(r.reason).toBeTruthy();
    }
  });

  it("REJECTS any transfer INTO zakat (zakat never mixes)", () => {
    const r = canTransfer("sadqa", "zakat");
    expect(r.allowed).toBe(false);
  });

  it("REJECTS madrasa -> masjid transfers on every path", () => {
    for (const from of ["sadqa", "umoomi", "fitrana", "tameerat"] as FundCode[]) {
      for (const to of ["masjid_tameer", "masjid_umoomi", "masjid_sadqa"] as FundCode[]) {
        expect(canTransfer(from, to).allowed).toBe(false);
      }
    }
  });

  it("REJECTS masjid -> madrasa transfers", () => {
    expect(canTransfer("masjid_umoomi", "umoomi").allowed).toBe(false);
    expect(canTransfer("masjid_sadqa", "sadqa").allowed).toBe(false);
  });

  it("REJECTS masjid -> masjid transfers across masjid funds (kept separate)", () => {
    expect(canTransfer("masjid_sadqa", "masjid_umoomi").allowed).toBe(false);
  });

  it("ALLOWS sadqa -> umoomi (same side, non-zakat)", () => {
    expect(canTransfer("sadqa", "umoomi").allowed).toBe(true);
  });

  it("ALLOWS umoomi -> tameerat", () => {
    expect(canTransfer("umoomi", "tameerat").allowed).toBe(true);
  });

  it("REJECTS a transfer to the same fund", () => {
    expect(canTransfer("sadqa", "sadqa").allowed).toBe(false);
  });
});

describe("fundCanGoNegative / hasSufficientBalance", () => {
  it("no fund may ever go negative", () => {
    const codes: FundCode[] = [
      "zakat",
      "sadqa",
      "fitrana",
      "tameerat",
      "umoomi",
      "masjid_tameer",
      "masjid_umoomi",
      "masjid_sadqa",
    ];
    for (const code of codes) expect(fundCanGoNegative(code)).toBe(false);
  });

  it("spending exactly the balance is allowed (zero, not negative)", () => {
    expect(hasSufficientBalance(10000, 10000)).toBe(true);
  });

  it("spending one paisa more than the balance is rejected", () => {
    expect(hasSufficientBalance(10000, 10001)).toBe(false);
  });
});
