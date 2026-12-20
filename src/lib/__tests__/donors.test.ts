import { describe, expect, it } from "vitest";
import { branches, donors, funds, settings, users } from "@/db/schema";
import type { Db } from "@/db";
import type { CurrentUser } from "../auth";
import {
  buildStatementText,
  createDonor,
  createPledge,
  donorStatementWhatsAppLink,
  getDonorDetail,
  getDonorMonthlyStatement,
  listDonors,
  listPledges,
  setPledgeStatus,
} from "../donors";
import { createReceipt } from "../receipts";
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
  return { branchId: branch.id, accountant, fundByCode };
}

const { db } = makeTestDb();

describe("donor directory", () => {
  it("creates a donor and lists it with zero totals", async () => {
    const seed = await seedBranch(db, "Donor Dir Jamia");
    const donor = await createDonor(db, seed.accountant, {
      name: "حاجی سلیم",
      phone: "03009876543",
      address: "ملتان",
    });
    expect(donor.name).toBe("حاجی سلیم");
    const list = await listDonors(db, seed.branchId);
    expect(list).toHaveLength(1);
    expect(list[0].totalGivenPaisa).toBe(0);
    expect(list[0].receiptCount).toBe(0);
    await expect(createDonor(db, seed.accountant, { name: "   " })).rejects.toThrow();
  });

  it("giving history totals come from receipts", async () => {
    const seed = await seedBranch(db, "History Jamia");
    const donor = await createDonor(db, seed.accountant, { name: "احمد رضا", phone: "03001234567" });
    await createReceipt(db, seed.accountant, {
      fundId: seed.fundByCode.get("zakat")!,
      donorId: donor.id,
      amountPaisa: 500_000,
      receivedDate: new Date("2026-12-05T10:00:00Z"),
    });
    await createReceipt(db, seed.accountant, {
      fundId: seed.fundByCode.get("sadqa")!,
      donorId: donor.id,
      amountPaisa: 150_000,
      receivedDate: new Date("2026-12-10T10:00:00Z"),
    });
    const detail = await getDonorDetail(db, seed.branchId, donor.id);
    expect(detail?.totalGivenPaisa).toBe(650_000);
    expect(detail?.receiptCount).toBe(2);
    expect(detail?.receipts.map((r) => r.serial)).toEqual(["SDQ-0001", "ZKT-0001"]); // newest first
    const list = await listDonors(db, seed.branchId);
    expect(list[0].totalGivenPaisa).toBe(650_000);
    expect(list[0].lastDonationAt?.toISOString()).toContain("2026-12-10");
  });

  it("branch scoping: donors of another branch are not listed", async () => {
    const a = await seedBranch(db, "Donor Scope A");
    const b = await seedBranch(db, "Donor Scope B");
    await createDonor(db, a.accountant, { name: "A Donor" });
    expect(await listDonors(db, a.branchId)).toHaveLength(1);
    expect(await listDonors(db, b.branchId)).toHaveLength(0);
    expect(await getDonorDetail(db, b.branchId, 1)).toBeNull();
  });
});

describe("monthly statement", () => {
  it("totals only the requested month, split per fund", async () => {
    const seed = await seedBranch(db, "Statement Jamia");
    const donor = await createDonor(db, seed.accountant, { name: "احمد رضا", phone: "03001234567" });
    // December: zakat 5,000 + sadqa 1,500 = 6,500. November: zakat 9,999 (excluded).
    await createReceipt(db, seed.accountant, {
      fundId: seed.fundByCode.get("zakat")!,
      donorId: donor.id,
      amountPaisa: 500_000,
      receivedDate: new Date("2026-12-05T10:00:00Z"),
    });
    await createReceipt(db, seed.accountant, {
      fundId: seed.fundByCode.get("sadqa")!,
      donorId: donor.id,
      amountPaisa: 150_000,
      receivedDate: new Date("2026-12-20T10:00:00Z"),
    });
    await createReceipt(db, seed.accountant, {
      fundId: seed.fundByCode.get("zakat")!,
      donorId: donor.id,
      amountPaisa: 999_900,
      receivedDate: new Date("2026-11-15T10:00:00Z"),
    });

    const dec = await getDonorMonthlyStatement(db, seed.branchId, donor.id, 2026, 12);
    expect(dec?.count).toBe(2);
    expect(dec?.totalPaisa).toBe(650_000);
    expect(dec?.perFund).toHaveLength(2);
    const byFund = new Map(dec?.perFund.map((f) => [f.fundCode, f.totalPaisa]));
    expect(byFund.get("zakat")).toBe(500_000);
    expect(byFund.get("sadqa")).toBe(150_000);

    const nov = await getDonorMonthlyStatement(db, seed.branchId, donor.id, 2026, 11);
    expect(nov?.count).toBe(1);
    expect(nov?.totalPaisa).toBe(999_900);

    const jan = await getDonorMonthlyStatement(db, seed.branchId, donor.id, 2027, 1);
    expect(jan?.count).toBe(0);
    expect(jan?.totalPaisa).toBe(0);
  });

  it("statement text lists receipts + per-fund totals + grand total", async () => {
    const seed = await seedBranch(db, "Statement Text Jamia");
    const donor = await createDonor(db, seed.accountant, { name: "احمد رضا", phone: "03001234567" });
    await createReceipt(db, seed.accountant, {
      fundId: seed.fundByCode.get("zakat")!,
      donorId: donor.id,
      amountPaisa: 500_000,
      receivedDate: new Date("2026-12-05T10:00:00Z"),
    });
    const st = await getDonorMonthlyStatement(db, seed.branchId, donor.id, 2026, 12);
    const text = buildStatementText(st!);
    expect(text).toContain("دسمبر 2026");
    expect(text).toContain("ZKT-0001");
    expect(text).toContain("Rs 5,000");
    expect(text).toContain("کل: Rs 5,000");
    const link = donorStatementWhatsAppLink(st!);
    expect(link).toContain("https://wa.me/923001234567?text=");
  });

  it("statement link is null when the donor has no phone", async () => {
    const seed = await seedBranch(db, "No Phone Jamia");
    const donor = await createDonor(db, seed.accountant, { name: "بے نام" });
    const st = await getDonorMonthlyStatement(db, seed.branchId, donor.id, 2026, 12);
    expect(donorStatementWhatsAppLink(st!)).toBeNull();
  });
});

describe("pledges", () => {
  it("creates, lists and fulfils a pledge", async () => {
    const seed = await seedBranch(db, "Pledge Jamia");
    const donor = await createDonor(db, seed.accountant, { name: "حاجی سلیم" });
    const pledge = await createPledge(db, seed.accountant, {
      donorId: donor.id,
      fundId: seed.fundByCode.get("zakat")!,
      amountPaisa: 1_000_000,
      frequency: "monthly",
      dueDay: 5,
    });
    expect(pledge.status).toBe("active");
    const list = await listPledges(db, seed.branchId, donor.id);
    expect(list).toHaveLength(1);
    expect(list[0].fundNameUr).toBe("زکوٰۃ");
    expect(list[0].donorName).toBe("حاجی سلیم");
    const done = await setPledgeStatus(db, seed.accountant, pledge.id, "fulfilled");
    expect(done.status).toBe("fulfilled");
    expect((await listDonors(db, seed.branchId))[0].activePledgeCount).toBe(0);
  });

  it("rejects bad pledges: zero amount, bad due day, unknown fund/donor", async () => {
    const seed = await seedBranch(db, "Bad Pledge Jamia");
    const donor = await createDonor(db, seed.accountant, { name: "حاجی سلیم" });
    await expect(
      createPledge(db, seed.accountant, {
        donorId: donor.id,
        fundId: seed.fundByCode.get("zakat")!,
        amountPaisa: 0,
      }),
    ).rejects.toThrow();
    await expect(
      createPledge(db, seed.accountant, {
        donorId: donor.id,
        fundId: seed.fundByCode.get("zakat")!,
        amountPaisa: 100_000,
        dueDay: 32,
      }),
    ).rejects.toThrow();
    await expect(
      createPledge(db, seed.accountant, {
        donorId: donor.id,
        fundId: 999999,
        amountPaisa: 100_000,
      }),
    ).rejects.toThrow("فنڈ نہیں ملا۔");
    await expect(setPledgeStatus(db, seed.accountant, 999999, "fulfilled")).rejects.toThrow();
  });
});
