import { describe, expect, it } from "vitest";
import { branches, donors, funds, ledgerEntries, settings, users } from "@/db/schema";
import { eq } from "drizzle-orm";
import type { Db } from "@/db";
import type { CurrentUser } from "../auth";
import {
  buildReceiptText,
  createReceipt,
  formatSerial,
  getReceiptDetail,
  listReceipts,
  markReceiptShared,
  nextReceiptNumbers,
  normalizeWaPhone,
  whatsAppLink,
} from "../receipts";
import { makeTestDb } from "./test-db";

const FUND_DEFS = [
  { kind: "madrasa", code: "zakat", nameUr: "زکوٰۃ", nameEn: "Zakat", isZakat: true, opening: 5_000_000 },
  { kind: "madrasa", code: "sadqa", nameUr: "صدقہ", nameEn: "Sadqa", isZakat: false, opening: 1_000_000 },
  { kind: "madrasa", code: "fitrana", nameUr: "فطرانہ", nameEn: "Fitrana", isZakat: false, opening: 0 },
  { kind: "madrasa", code: "tameerat", nameUr: "تعمیرات", nameEn: "Tameerat", isZakat: false, opening: 2_000_000 },
  { kind: "madrasa", code: "umoomi", nameUr: "عمومی", nameEn: "Umoomi", isZakat: false, opening: 2_000_000 },
  { kind: "masjid", code: "masjid_tameer", nameUr: "تعمیر مسجد", nameEn: "Masjid Tameer", isZakat: false, opening: 0 },
  { kind: "masjid", code: "masjid_umoomi", nameUr: "مسجد عمومی", nameEn: "Masjid Umoomi", isZakat: false, opening: 0 },
  { kind: "masjid", code: "masjid_sadqa", nameUr: "صدقہ مسجد", nameEn: "Masjid Sadqa", isZakat: false, opening: 0 },
] as const;

interface Seed {
  branchId: number;
  accountant: CurrentUser;
  fundByCode: Map<string, number>;
  donorId: number;
}

async function seedBranch(db: Db, name: string): Promise<Seed> {
  const [branch] = await db
    .insert(branches)
    .values({ name, city: "Multan" })
    .returning({ id: branches.id });
  await db.insert(settings).values({
    branchId: branch.id,
    madrasaName: name,
    muhtamimName: "Test Muhtamim",
    isSetupComplete: true,
  });
  const [u] = await db
    .insert(users)
    .values({ branchId: branch.id, name: "Test Accountant", role: "accountant", pinHash: "hashed" })
    .returning({ id: users.id });
  const accountant: CurrentUser = { id: u.id, branchId: branch.id, name: "Test Accountant", role: "accountant" };
  const fundByCode = new Map<string, number>();
  for (const f of FUND_DEFS) {
    const [row] = await db
      .insert(funds)
      .values({
        branchId: branch.id,
        kind: f.kind as "madrasa" | "masjid",
        code: f.code as (typeof FUND_DEFS)[number]["code"],
        nameUr: f.nameUr,
        nameEn: f.nameEn,
        openingBalancePaisa: f.opening,
        isZakat: f.isZakat,
      })
      .returning({ id: funds.id });
    fundByCode.set(f.code, row.id);
  }
  const [donor] = await db
    .insert(donors)
    .values({ branchId: branch.id, name: "احمد رضا", phone: "03001234567", address: "ملتان" })
    .returning({ id: donors.id });
  return { branchId: branch.id, accountant, fundByCode, donorId: donor.id };
}

const { db } = makeTestDb();

describe("receipt numbering", () => {
  it("sequential per branch+series: ZKT-0001, ZKT-0002, ZKT-0003", async () => {
    const seed = await seedBranch(db, "Numbering Jamia");
    const zakatId = seed.fundByCode.get("zakat")!;
    const serials: string[] = [];
    for (let i = 0; i < 3; i++) {
      const r = await createReceipt(db, seed.accountant, {
        fundId: zakatId,
        donorId: seed.donorId,
        amountPaisa: 100_000,
      });
      serials.push(r.serial);
    }
    expect(serials).toEqual(["ZKT-0001", "ZKT-0002", "ZKT-0003"]);
  });

  it("series are independent: GEN starts at 1 even after ZKT receipts", async () => {
    const seed = await seedBranch(db, "Series Jamia");
    await createReceipt(db, seed.accountant, {
      fundId: seed.fundByCode.get("zakat")!,
      donorId: seed.donorId,
      amountPaisa: 100_000,
    });
    const gen = await createReceipt(db, seed.accountant, {
      fundId: seed.fundByCode.get("umoomi")!,
      donorId: seed.donorId,
      amountPaisa: 50_000,
    });
    expect(gen.serial).toBe("GEN-0001");
    const msj = await createReceipt(db, seed.accountant, {
      fundId: seed.fundByCode.get("masjid_umoomi")!,
      donorId: seed.donorId,
      amountPaisa: 50_000,
    });
    expect(msj.serial).toBe("MSJ-0001");
    expect(formatSerial("SDQ", 12)).toBe("SDQ-0012");
  });

  it("per-branch: branch 2 ZKT starts at 1 again, no collision", async () => {
    const a = await seedBranch(db, "Num Branch A");
    const b = await seedBranch(db, "Num Branch B");
    const ra = await createReceipt(db, a.accountant, {
      fundId: a.fundByCode.get("zakat")!,
      donorId: a.donorId,
      amountPaisa: 100_000,
    });
    const rb = await createReceipt(db, b.accountant, {
      fundId: b.fundByCode.get("zakat")!,
      donorId: b.donorId,
      amountPaisa: 100_000,
    });
    expect(ra.serial).toBe("ZKT-0001");
    expect(rb.serial).toBe("ZKT-0001");
    expect(ra.receiptId).not.toBe(rb.receiptId);
  });

  it("next-number preview follows the counter", async () => {
    const seed = await seedBranch(db, "Preview Jamia");
    const before = await nextReceiptNumbers(db, seed.branchId);
    expect(before.ZKT).toBe(1);
    await createReceipt(db, seed.accountant, {
      fundId: seed.fundByCode.get("zakat")!,
      donorId: seed.donorId,
      amountPaisa: 100_000,
    });
    const after = await nextReceiptNumbers(db, seed.branchId);
    expect(after.ZKT).toBe(2);
    expect(after.GEN).toBe(1);
  });
});

describe("receipt creates a matching ledger entry", () => {
  it("one receipt = one income entry, same amount, linked by reference", async () => {
    const seed = await seedBranch(db, "Ledger Jamia");
    const zakatId = seed.fundByCode.get("zakat")!;
    const before = await db.select().from(ledgerEntries).where(eq(ledgerEntries.branchId, seed.branchId));
    expect(before).toHaveLength(0);
    const created = await createReceipt(db, seed.accountant, {
      fundId: zakatId,
      donorId: seed.donorId,
      amountPaisa: 250_000,
      hijriDate: "15 رجب 1447",
      remarks: "ماہانہ عطیہ",
    });
    const entries = await db.select().from(ledgerEntries).where(eq(ledgerEntries.branchId, seed.branchId));
    expect(entries).toHaveLength(1);
    expect(entries[0].type).toBe("income");
    expect(entries[0].fundId).toBe(zakatId);
    expect(entries[0].amountPaisa).toBe(250_000);
    expect(entries[0].referenceType).toBe("receipt");
    expect(entries[0].referenceId).toBe(created.receiptId);
    expect(entries[0].hijriDate).toBe("15 رجب 1447");
  });

  it("a failed receipt writes NO receipt and NO ledger entry", async () => {
    const seed = await seedBranch(db, "Failed Jamia");
    await expect(
      createReceipt(db, seed.accountant, {
        fundId: seed.fundByCode.get("zakat")!,
        donorId: seed.donorId,
        amountPaisa: 0,
      }),
    ).rejects.toThrow();
    await expect(
      createReceipt(db, seed.accountant, {
        fundId: 999999,
        donorId: seed.donorId,
        amountPaisa: 100_000,
      }),
    ).rejects.toThrow("فنڈ نہیں ملا۔");
    expect(await listReceipts(db, seed.branchId)).toHaveLength(0);
    expect(await db.select().from(ledgerEntries).where(eq(ledgerEntries.branchId, seed.branchId))).toHaveLength(0);
  });

  it("donor from another branch is rejected", async () => {
    const a = await seedBranch(db, "Donor Branch A");
    const b = await seedBranch(db, "Donor Branch B");
    await expect(
      createReceipt(db, a.accountant, {
        fundId: a.fundByCode.get("zakat")!,
        donorId: b.donorId,
        amountPaisa: 100_000,
      }),
    ).rejects.toThrow("عطیہ دہندہ نہیں ملا۔");
  });

  it("new donor name creates the donor (find-or-create)", async () => {
    const seed = await seedBranch(db, "New Donor Jamia");
    const created = await createReceipt(db, seed.accountant, {
      fundId: seed.fundByCode.get("sadqa")!,
      donorName: "نیا عطیہ دہندہ",
      donorPhone: "03211234567",
      amountPaisa: 100_000,
    });
    const detail = await getReceiptDetail(db, seed.branchId, created.receiptId);
    expect(detail?.donorName).toBe("نیا عطیہ دہندہ");
    // Second receipt with the same name reuses the donor, no duplicate.
    await createReceipt(db, seed.accountant, {
      fundId: seed.fundByCode.get("sadqa")!,
      donorName: "نیا عطیہ دہندہ",
      amountPaisa: 50_000,
    });
    const all = await db.select().from(donors).where(eq(donors.branchId, seed.branchId));
    expect(all.filter((d) => d.name === "نیا عطیہ دہندہ")).toHaveLength(1);
  });
});

describe("receipt detail + WhatsApp share", () => {
  it("detail carries fund, donor, madrasa name and Hijri date", async () => {
    const seed = await seedBranch(db, "Detail Jamia");
    const created = await createReceipt(db, seed.accountant, {
      fundId: seed.fundByCode.get("zakat")!,
      donorId: seed.donorId,
      amountPaisa: 500_000,
      hijriDate: "15 رجب 1447",
    });
    const detail = await getReceiptDetail(db, seed.branchId, created.receiptId);
    expect(detail?.serial).toBe("ZKT-0001");
    expect(detail?.fundNameUr).toBe("زکوٰۃ");
    expect(detail?.donorName).toBe("احمد رضا");
    expect(detail?.madrasaName).toBe("Detail Jamia");
    expect(detail?.hijriDate).toBe("15 رجب 1447");
    expect(detail?.whatsappSent).toBe(false);
    await markReceiptShared(db, seed.accountant, created.receiptId);
    expect((await getReceiptDetail(db, seed.branchId, created.receiptId))?.whatsappSent).toBe(true);
  });

  it("receipt text is Urdu with serial, fund, amount, Hijri date", () => {
    const text = buildReceiptText({
      madrasaName: "جامعہ قاسم العلوم",
      serial: "ZKT-0001",
      receivedDate: new Date("2026-12-20T00:00:00Z"),
      hijriDate: "15 رجب 1447",
      donorName: "احمد رضا",
      fundNameUr: "زکوٰۃ",
      amountPaisa: 500_000,
    });
    expect(text).toContain("ZKT-0001");
    expect(text).toContain("زکوٰۃ");
    expect(text).toContain("Rs 5,000");
    expect(text).toContain("15 رجب 1447");
    expect(text).toContain("احمد رضا");
  });

  it("wa.me link normalizes Pakistani numbers; null with no phone", () => {
    expect(normalizeWaPhone("03001234567")).toBe("923001234567");
    expect(normalizeWaPhone("+92 300 1234567")).toBe("923001234567");
    expect(normalizeWaPhone("923001234567")).toBe("923001234567");
    expect(normalizeWaPhone(null)).toBeNull();
    const link = whatsAppLink("03001234567", "رسید ZKT-0001");
    expect(link).toContain("https://wa.me/923001234567?text=");
    expect(link).toContain(encodeURIComponent("رسید ZKT-0001"));
    expect(whatsAppLink(null, "x")).toBeNull();
  });

  it("list filters by fund and series", async () => {
    const seed = await seedBranch(db, "List Jamia");
    await createReceipt(db, seed.accountant, {
      fundId: seed.fundByCode.get("zakat")!,
      donorId: seed.donorId,
      amountPaisa: 100_000,
    });
    await createReceipt(db, seed.accountant, {
      fundId: seed.fundByCode.get("umoomi")!,
      donorId: seed.donorId,
      amountPaisa: 100_000,
    });
    expect((await listReceipts(db, seed.branchId, { series: "ZKT" })).length).toBe(1);
    expect((await listReceipts(db, seed.branchId, { fundId: seed.fundByCode.get("umoomi")! })).length).toBe(1);
    expect((await listReceipts(db, seed.branchId)).length).toBe(2);
  });
});
