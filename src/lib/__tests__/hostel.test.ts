import { describe, expect, it } from "vitest";
import { perHeadMessShare, validateHostelWaiver, validateMessExpense } from "../hostel";

describe("validateHostelWaiver — zakat lock (spec §4 #11)", () => {
  it("REJECTS a ghair-mustahiq hostel waiver from zakat", () => {
    const r = validateHostelWaiver("zakat", false, 10000000, 200000);
    expect(r.allowed).toBe(false);
    expect(r.reasonUr).toContain("زکوٰۃ");
    expect(r.reasonUr).toContain("مستحق");
  });

  it("ALLOWS a mustahiq hostel waiver from zakat (balance falls)", () => {
    expect(validateHostelWaiver("zakat", true, 10000000, 200000).allowed).toBe(true);
  });

  it("ALLOWS a ghair-mustahiq waiver from Umoomi", () => {
    expect(validateHostelWaiver("umoomi", false, 10000000, 200000).allowed).toBe(true);
  });

  it("REJECTS a waiver bigger than the fund balance", () => {
    expect(validateHostelWaiver("zakat", true, 100000, 200000).allowed).toBe(false);
  });
});

describe("validateMessExpense — zakat lock (spec §4 #12)", () => {
  it("REJECTS a mixed-mustahiq mess expense from zakat", () => {
    const r = validateMessExpense("zakat", true, 10000000, 500000);
    expect(r.allowed).toBe(false);
    expect(r.reasonUr).toContain("زکوٰۃ");
    expect(r.reasonUr).toContain("مخلوط");
  });

  it("ALLOWS a mustahiq-only mess expense from zakat", () => {
    expect(validateMessExpense("zakat", false, 10000000, 500000).allowed).toBe(true);
  });

  it("ALLOWS a mixed mess from Umoomi", () => {
    expect(validateMessExpense("umoomi", true, 10000000, 500000).allowed).toBe(true);
  });

  it("REJECTS a mess expense from the Tameer fund (construction only)", () => {
    expect(validateMessExpense("tameerat", false, 10000000, 500000).allowed).toBe(false);
  });

  it("REJECTS a mess expense bigger than the fund balance", () => {
    expect(validateMessExpense("umoomi", true, 100000, 500000).allowed).toBe(false);
  });
});

describe("perHeadMessShare", () => {
  it("Rs 10,000 mess / 10 residents = Rs 1,000 per head", () => {
    expect(perHeadMessShare(1000000, 10)).toBe(100000);
  });

  it("0 residents = 0 per head (no division by zero)", () => {
    expect(perHeadMessShare(1000000, 0)).toBe(0);
  });

  it("floors to whole rupees", () => {
    // 1000 Rs / 3 = 333.33… → 333 Rs
    expect(perHeadMessShare(100000, 3)).toBe(33300);
  });
});
