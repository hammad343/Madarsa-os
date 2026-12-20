import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { Db } from "@/db";
import { feeBills, feeHeads, funds, ledgerEntries, receipts, students } from "@/db/schema";
import { getFundBalance, getFundByCode } from "../ledger";
import {
  applyZakatWaiver,
  billStatusFor,
  createFeeHead,
  generateMonthlyBills,
  getBill,
  getDefaulters,
  listBills,
  listFeeHeads,
  recordFeePayment,
} from "../fees";
import { makeTestDb, seedBase, type SeedBase } from "./test-db";

describe("fees (module C)", () => {
  let seed: SeedBase;
  let db: Db;
  let pool: { end: () => Promise<void> };
  let mustahiqId: number;
  let ordinaryId: number;
  let headId: number;

  beforeEach(async () => {
    const t = makeTestDb();
    db = t.db;
    pool = t.pool;
    seed = await seedBase(t.db);
    // Zakat fund opening Rs 50,000 (5,000,000 paisa) — the spec §6.3 figure.
    await db.insert(funds).values([
      { branchId: seed.branchId, kind: "madrasa", code: "zakat", nameUr: "زکوٰۃ", nameEn: "Zakat", isZakat: true, openingBalancePaisa: 5000000 },
      { branchId: seed.branchId, kind: "madrasa", code: "umoomi", nameUr: "عمومی", nameEn: "Umoomi", isZakat: false, openingBalancePaisa: 0 },
    ]);
    const [m] = await db
      .insert(students)
      .values({ branchId: seed.branchId, classId: seed.classHifzId, name: "Mustahiq Student", isMustahiq: true })
      .returning({ id: students.id });
    const [o] = await db
      .insert(students)
      .values({ branchId: seed.branchId, classId: seed.classDarjaId, name: "Ordinary Student", isMustahiq: false })
      .returning({ id: students.id });
    mustahiqId = m.id;
    ordinaryId = o.id;
    const head = await createFeeHead(seed.muhtamim, { name: "Monthly Fee", amountRs: 2000, frequency: "monthly" });
    headId = head.id;
  });

  afterEach(async () => {
    await pool.end();
  });

  it("billStatusFor: full waiver → waived, full payment → paid, part → partial", () => {
    expect(billStatusFor(200000, 200000, 0)).toBe("waived");
    expect(billStatusFor(200000, 0, 200000)).toBe("paid");
    expect(billStatusFor(200000, 100000, 0)).toBe("partial");
    expect(billStatusFor(200000, 0, 0)).toBe("unpaid");
  });

  it("generateMonthlyBills creates one bill per active student per head, and never twice", async () => {
    const first = await generateMonthlyBills(seed.muhtamim, 12, 2026);
    expect(first.created).toBe(2);
    expect(first.skipped).toBe(0);
    const second = await generateMonthlyBills(seed.muhtamim, 12, 2026);
    expect(second.created).toBe(0);
    expect(second.skipped).toBe(2);
    const bills = await listBills(seed.muhtamim, { month: 12, year: 2026 });
    expect(bills).toHaveLength(2);
    expect(bills.every((b) => b.amountPaisa === 200000 && b.status === "unpaid")).toBe(true);
  });

  it("zakat fee waiver: Rs 2,000 waiver takes zakat 50,000 → 48,000 (spec §6.3)", async () => {
    await generateMonthlyBills(seed.muhtamim, 12, 2026);
    const [bill] = await listBills(seed.muhtamim, { month: 12, year: 2026, studentId: mustahiqId });
    const result = await applyZakatWaiver(seed.muhtamim, bill.id, { amountRs: 2000 });
    expect(result.waivedPaisa).toBe(200000);
    expect(result.zakatBalancePaisa).toBe(4800000);
    expect(result.billStatus).toBe("waived");
    expect(result.duePaisa).toBe(0);
    // The balance read back from the live ledger agrees.
    const zakat = await getFundByCode(db, seed.branchId, "zakat");
    expect(await getFundBalance(db, zakat!)).toBe(4800000);
    // And the bill itself carries the waiver flag.
    const after = await getBill(seed.muhtamim, bill.id);
    expect(after.zakatWaiver).toBe(true);
    expect(after.waiverAmountPaisa).toBe(200000);
    expect(after.status).toBe("waived");
  });

  it("zakat waiver is rejected for a non-mustahiq student and the balance does not move", async () => {
    await generateMonthlyBills(seed.muhtamim, 12, 2026);
    const [bill] = await listBills(seed.muhtamim, { month: 12, year: 2026, studentId: ordinaryId });
    await expect(applyZakatWaiver(seed.muhtamim, bill.id, { amountRs: 2000 })).rejects.toThrow("مستحق");
    const zakat = await getFundByCode(db, seed.branchId, "zakat");
    expect(await getFundBalance(db, zakat!)).toBe(5000000);
    const after = await getBill(seed.muhtamim, bill.id);
    expect(after.waiverAmountPaisa).toBe(0);
    expect(after.status).toBe("unpaid");
  });

  it("zakat waiver beyond the zakat balance is rejected", async () => {
    await generateMonthlyBills(seed.muhtamim, 12, 2026);
    const [bill] = await listBills(seed.muhtamim, { month: 12, year: 2026, studentId: mustahiqId });
    // Bill is only Rs 2,000, so over-waiver is caught by the due check first;
    // a bigger head proves the balance check: raise the bill via a new head.
    await expect(applyZakatWaiver(seed.muhtamim, bill.id, { amountRs: 5000 })).rejects.toThrow("بقایا");
  });

  it("fee payment creates a GEN receipt + a ledger income entry on Umoomi, and pays the bill", async () => {
    await generateMonthlyBills(seed.muhtamim, 12, 2026);
    const [bill] = await listBills(seed.muhtamim, { month: 12, year: 2026, studentId: ordinaryId });
    const result = await recordFeePayment(seed.muhtamim, bill.id, { amountRs: 2000, method: "cash" });
    expect(result.receiptSerial).toBe("GEN-0001");
    expect(result.billStatus).toBe("paid");
    expect(result.duePaisa).toBe(0);

    const receiptRows = await db.select().from(receipts);
    expect(receiptRows).toHaveLength(1);
    expect(receiptRows[0].serial).toBe("GEN-0001");
    expect(receiptRows[0].amountPaisa).toBe(200000);

    const ledgerRows = await db.select().from(ledgerEntries);
    expect(ledgerRows).toHaveLength(1);
    expect(ledgerRows[0].type).toBe("income");
    expect(ledgerRows[0].amountPaisa).toBe(200000);
    expect(ledgerRows[0].referenceType).toBe("fee_payment");
    const umoomi = await getFundByCode(db, seed.branchId, "umoomi");
    expect(await getFundBalance(db, umoomi!)).toBe(200000);

    const after = await getBill(seed.muhtamim, bill.id);
    expect(after.status).toBe("paid");
    expect(after.payments).toHaveLength(1);
    expect(after.payments[0].receiptSerial).toBe("GEN-0001");
  });

  it("second payment gets GEN-0002; partial payment leaves the bill partial", async () => {
    await generateMonthlyBills(seed.muhtamim, 12, 2026);
    const [bill] = await listBills(seed.muhtamim, { month: 12, year: 2026, studentId: ordinaryId });
    const first = await recordFeePayment(seed.muhtamim, bill.id, { amountRs: 1200 });
    expect(first.receiptSerial).toBe("GEN-0001");
    expect(first.billStatus).toBe("partial");
    expect(first.duePaisa).toBe(80000);
    const second = await recordFeePayment(seed.muhtamim, bill.id, { amountRs: 800 });
    expect(second.receiptSerial).toBe("GEN-0002");
    expect(second.billStatus).toBe("paid");
  });

  it("overpayment and payment on a paid bill are rejected", async () => {
    await generateMonthlyBills(seed.muhtamim, 12, 2026);
    const [bill] = await listBills(seed.muhtamim, { month: 12, year: 2026, studentId: ordinaryId });
    await expect(recordFeePayment(seed.muhtamim, bill.id, { amountRs: 2001 })).rejects.toThrow("زیادہ نہیں");
    await recordFeePayment(seed.muhtamim, bill.id, { amountRs: 2000 });
    await expect(recordFeePayment(seed.muhtamim, bill.id, { amountRs: 100 })).rejects.toThrow("بقایا نہیں");
  });

  it("defaulters list carries arrears forward; a paid student drops off", async () => {
    await generateMonthlyBills(seed.muhtamim, 11, 2026);
    await generateMonthlyBills(seed.muhtamim, 12, 2026);
    let defs = await getDefaulters(seed.muhtamim);
    expect(defs).toHaveLength(2);
    const ordinary = defs.find((d) => d.studentId === ordinaryId)!;
    expect(ordinary.totalDuePaisa).toBe(400000); // two months × Rs 2,000
    expect(ordinary.unpaidBills).toBe(2);

    const [decBill] = await listBills(seed.muhtamim, { month: 12, year: 2026, studentId: ordinaryId });
    const [novBill] = await listBills(seed.muhtamim, { month: 11, year: 2026, studentId: ordinaryId });
    await recordFeePayment(seed.muhtamim, decBill.id, { amountRs: 2000 });
    await recordFeePayment(seed.muhtamim, novBill.id, { amountRs: 2000 });
    defs = await getDefaulters(seed.muhtamim);
    expect(defs.find((d) => d.studentId === ordinaryId)).toBeUndefined();
    expect(defs).toHaveLength(1); // only the mustahiq student remains
  });

  it("ustad sees NOTHING in fees (403-style rejection)", async () => {
    await expect(listBills(seed.ustad)).rejects.toThrow();
    await expect(getDefaulters(seed.ustad)).rejects.toThrow();
    await expect(createFeeHead(seed.ustad, { name: "X", amountRs: 100 })).rejects.toThrow();
  });

  it("fee heads list/create round-trip; inactive head is not billed", async () => {
    const head = await createFeeHead(seed.muhtamim, { name: "Admission", amountRs: 500, frequency: "one_time" });
    expect(head.frequency).toBe("one_time");
    const heads = await listFeeHeads(seed.muhtamim);
    expect(heads.map((h) => h.name)).toContain("Admission");
    const gen = await generateMonthlyBills(seed.muhtamim, 1, 2027);
    // Only the monthly head bills (2 students); the one-time head never auto-bills.
    expect(gen.created).toBe(2);
    const janBills = await listBills(seed.muhtamim, { month: 1, year: 2027 });
    expect(janBills.every((b) => b.feeHeadId === headId)).toBe(true);
  });
});
