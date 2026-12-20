import { describe, expect, it } from "vitest";
import { branches, funds, settings, users } from "@/db/schema";
import type { Db } from "@/db";
import type { CurrentUser } from "../auth";
import {
  approveTransfer,
  cancelTransfer,
  createLedgerEntry,
  getFundBalanceById,
  getFundBalances,
  listLedgerEntries,
  listPendingTransfers,
  requestTransfer,
  URDU_REJECTIONS,
} from "../ledger";
import { getFundBalances as getMasjidFundBalances } from "../masjid";
import { getMonthlyFundReport } from "../reports";
import { getConsolidatedCommitteeReport } from "../branches";
import { makeTestDb } from "./test-db";

/**
 * Ledger service tests (pg-mem, real migration, real Drizzle queries via
 * the shared test-db harness). Amounts are integer paisa.
 *
 * NOTE: pg-mem 2.9 silently ignores ROLLBACK, so a mid-transaction
 * failure cannot be shown to roll back here — atomicity is verified by
 * the success path (receipt + ledger row written together) and by
 * rejections writing NOTHING (validation runs before any write).
 */

const FUND_DEFS = [
  { kind: "madrasa", code: "zakat", nameUr: "زکوٰۃ", nameEn: "Zakat", isZakat: true, opening: 5_000_000 },
  { kind: "madrasa", code: "sadqa", nameUr: "صدقہ", nameEn: "Sadqa", isZakat: false, opening: 1_000_000 },
  { kind: "madrasa", code: "fitrana", nameUr: "فطرانہ", nameEn: "Fitrana", isZakat: false, opening: 0 },
  { kind: "madrasa", code: "tameerat", nameUr: "تعمیرات", nameEn: "Tameerat", isZakat: false, opening: 2_000_000 },
  { kind: "madrasa", code: "umoomi", nameUr: "عمومی", nameEn: "Umoomi", isZakat: false, opening: 2_000_000 },
  { kind: "masjid", code: "masjid_tameer", nameUr: "تعمیر مسجد", nameEn: "Masjid Tameer", isZakat: false, opening: 0 },
  { kind: "masjid", code: "masjid_umoomi", nameUr: "مسجد عمومی", nameEn: "Masjid Umoomi", isZakat: false, opening: 1_896_800 },
  { kind: "masjid", code: "masjid_sadqa", nameUr: "صدقہ مسجد", nameEn: "Masjid Sadqa", isZakat: false, opening: 0 },
] as const;

interface Seed {
  branchId: number;
  muhtamim: CurrentUser;
  nazim: CurrentUser;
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
  const mkUser = async (role: "muhtamim" | "nazim" | "accountant"): Promise<CurrentUser> => {
    const [u] = await db
      .insert(users)
      .values({ branchId: branch.id, name: `Test ${role}`, role, pinHash: "hashed" })
      .returning({ id: users.id });
    return { id: u.id, branchId: branch.id, name: `Test ${role}`, role };
  };
  const [muhtamim, nazim, accountant] = await Promise.all([
    mkUser("muhtamim"),
    mkUser("nazim"),
    mkUser("accountant"),
  ]);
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
  return { branchId: branch.id, muhtamim, nazim, accountant, fundByCode };
}

const { db } = makeTestDb();

describe("fund balances", () => {
  it("opening balances come from setup data, per fund", async () => {
    const seed = await seedBranch(db, "Balances Jamia");
    const balances = await getFundBalances(db, seed.branchId);
    expect(balances).toHaveLength(8);
    const byCode = new Map(balances.map((b) => [b.code, b]));
    expect(byCode.get("zakat")?.balancePaisa).toBe(5_000_000);
    expect(byCode.get("sadqa")?.balancePaisa).toBe(1_000_000);
    expect(byCode.get("masjid_umoomi")?.balancePaisa).toBe(1_896_800);
    // Masjid balances are reported but never mixed into madrasa funds.
    expect(byCode.get("zakat")?.kind).toBe("madrasa");
    expect(byCode.get("masjid_umoomi")?.kind).toBe("masjid");
  });

  it("income adds and expense subtracts per fund", async () => {
    const seed = await seedBranch(db, "Income Jamia");
    const zakatId = seed.fundByCode.get("zakat")!;
    await createLedgerEntry(db, seed.accountant, {
      fundId: zakatId,
      type: "income",
      amountPaisa: 500_000,
      description: "عطیہ",
    });
    await createLedgerEntry(db, seed.accountant, {
      fundId: zakatId,
      type: "expense",
      amountPaisa: 200_000,
      purpose: "fee-waiver",
      description: "فیس چھوٹ",
    });
    // Spec §6.3 shape: 50,000 − 2,000 = 48,000 (here in paisa, with a
    // 5,000 income on top): 5,000,000 + 500,000 − 200,000 = 5,300,000.
    expect(await getFundBalanceById(db, seed.branchId, zakatId)).toBe(5_300_000);
  });

  it("zakat fee waiver: 50,000 − 2,000 = 48,000 (spec §6.3)", async () => {
    const seed = await seedBranch(db, "Waiver Jamia");
    const zakatId = seed.fundByCode.get("zakat")!;
    await createLedgerEntry(db, seed.accountant, {
      fundId: zakatId,
      type: "expense",
      amountPaisa: 200_000,
      purpose: "fee-waiver",
    });
    expect(await getFundBalanceById(db, seed.branchId, zakatId)).toBe(4_800_000);
  });

  it("branch scoping: branch 2 funds are invisible to branch 1", async () => {
    const a = await seedBranch(db, "Branch A");
    const b = await seedBranch(db, "Branch B");
    const balancesA = await getFundBalances(db, a.branchId);
    const balancesB = await getFundBalances(db, b.branchId);
    expect(balancesA).toHaveLength(8);
    expect(balancesB).toHaveLength(8);
    expect(balancesA.map((x) => x.fundId)).not.toEqual(balancesB.map((x) => x.fundId));
    await createLedgerEntry(db, b.accountant, {
      fundId: b.fundByCode.get("zakat")!,
      type: "income",
      amountPaisa: 100_000,
    });
    expect(await getFundBalanceById(db, a.branchId, a.fundByCode.get("zakat")!)).toBe(5_000_000);
    expect(await getFundBalanceById(db, b.branchId, b.fundByCode.get("zakat")!)).toBe(5_100_000);
  });
});

describe("zakat lock — expenses", () => {
  it("REJECTS zakat → salary, balance unchanged, Urdu message", async () => {
    const seed = await seedBranch(db, "Zakat Salary Jamia");
    const zakatId = seed.fundByCode.get("zakat")!;
    await expect(
      createLedgerEntry(db, seed.accountant, {
        fundId: zakatId,
        type: "expense",
        amountPaisa: 100_000,
        purpose: "salary",
      }),
    ).rejects.toThrow(URDU_REJECTIONS.salary);
    expect(await getFundBalanceById(db, seed.branchId, zakatId)).toBe(5_000_000);
    expect(await listLedgerEntries(db, seed.branchId)).toHaveLength(0);
  });

  it("REJECTS zakat → electricity / construction / general", async () => {
    const seed = await seedBranch(db, "Zakat Other Jamia");
    const zakatId = seed.fundByCode.get("zakat")!;
    for (const purpose of ["electricity", "construction", "general"] as const) {
      await expect(
        createLedgerEntry(db, seed.accountant, { fundId: zakatId, type: "expense", amountPaisa: 1000, purpose }),
      ).rejects.toThrow();
    }
    expect(await getFundBalanceById(db, seed.branchId, zakatId)).toBe(5_000_000);
  });

  it("REJECTS tameer → salary and tameer → electricity", async () => {
    const seed = await seedBranch(db, "Tameer Jamia");
    const tameerId = seed.fundByCode.get("tameerat")!;
    await expect(
      createLedgerEntry(db, seed.accountant, { fundId: tameerId, type: "expense", amountPaisa: 1000, purpose: "salary" }),
    ).rejects.toThrow(URDU_REJECTIONS["tameer-salary"]);
    await expect(
      createLedgerEntry(db, seed.accountant, { fundId: tameerId, type: "expense", amountPaisa: 1000, purpose: "electricity" }),
    ).rejects.toThrow(URDU_REJECTIONS["tameer-electricity"]);
    expect(await getFundBalanceById(db, seed.branchId, tameerId)).toBe(2_000_000);
  });

  it("ALLOWS salary from umoomi and construction from tameerat", async () => {
    const seed = await seedBranch(db, "Allowed Jamia");
    await createLedgerEntry(db, seed.accountant, {
      fundId: seed.fundByCode.get("umoomi")!,
      type: "expense",
      amountPaisa: 100_000,
      purpose: "salary",
    });
    await createLedgerEntry(db, seed.accountant, {
      fundId: seed.fundByCode.get("tameerat")!,
      type: "expense",
      amountPaisa: 100_000,
      purpose: "construction",
    });
    expect(await getFundBalanceById(db, seed.branchId, seed.fundByCode.get("umoomi")!)).toBe(1_900_000);
    expect(await getFundBalanceById(db, seed.branchId, seed.fundByCode.get("tameerat")!)).toBe(1_900_000);
  });
});

describe("never-negative rule", () => {
  it("REJECTS an expense that would take a fund negative", async () => {
    const seed = await seedBranch(db, "Negative Jamia");
    const sadqaId = seed.fundByCode.get("sadqa")!;
    // Balance is exactly 1,000,000 — spending it all is fine, one paisa more is not.
    await createLedgerEntry(db, seed.accountant, {
      fundId: sadqaId,
      type: "expense",
      amountPaisa: 1_000_000,
      purpose: "general",
    });
    expect(await getFundBalanceById(db, seed.branchId, sadqaId)).toBe(0);
    await expect(
      createLedgerEntry(db, seed.accountant, {
        fundId: sadqaId,
        type: "expense",
        amountPaisa: 1,
        purpose: "general",
      }),
    ).rejects.toThrow(URDU_REJECTIONS.negative);
    expect(await getFundBalanceById(db, seed.branchId, sadqaId)).toBe(0);
  });

  it("REJECTS zero / negative amounts", async () => {
    const seed = await seedBranch(db, "Zero Jamia");
    await expect(
      createLedgerEntry(db, seed.accountant, {
        fundId: seed.fundByCode.get("sadqa")!,
        type: "income",
        amountPaisa: 0,
      }),
    ).rejects.toThrow();
  });
});

describe("transfers", () => {
  it("REJECTS zakat → general transfer, nothing moves", async () => {
    const seed = await seedBranch(db, "Zakat Transfer Jamia");
    await expect(
      requestTransfer(db, seed.accountant, {
        fromFundId: seed.fundByCode.get("zakat")!,
        toFundId: seed.fundByCode.get("umoomi")!,
        amountPaisa: 100_000,
      }),
    ).rejects.toThrow(URDU_REJECTIONS["general-transfer"]);
    expect(await listLedgerEntries(db, seed.branchId)).toHaveLength(0);
  });

  it("REJECTS any transfer OUT of zakat (to sadqa / tameerat / masjid)", async () => {
    const seed = await seedBranch(db, "Zakat Out Jamia");
    for (const to of ["sadqa", "tameerat", "masjid_umoomi"] as const) {
      await expect(
        requestTransfer(db, seed.accountant, {
          fromFundId: seed.fundByCode.get("zakat")!,
          toFundId: seed.fundByCode.get(to)!,
          amountPaisa: 100_000,
        }),
      ).rejects.toThrow();
    }
    expect(await listLedgerEntries(db, seed.branchId)).toHaveLength(0);
  });

  it("REJECTS madrasa ↔ masjid transfers both ways", async () => {
    const seed = await seedBranch(db, "Mix Jamia");
    await expect(
      requestTransfer(db, seed.accountant, {
        fromFundId: seed.fundByCode.get("sadqa")!,
        toFundId: seed.fundByCode.get("masjid_umoomi")!,
        amountPaisa: 100_000,
      }),
    ).rejects.toThrow();
    await expect(
      requestTransfer(db, seed.accountant, {
        fromFundId: seed.fundByCode.get("masjid_umoomi")!,
        toFundId: seed.fundByCode.get("umoomi")!,
        amountPaisa: 100_000,
      }),
    ).rejects.toThrow();
  });

  it("REJECTS a transfer that would take the source fund negative", async () => {
    const seed = await seedBranch(db, "Transfer Negative Jamia");
    await expect(
      requestTransfer(db, seed.nazim, {
        fromFundId: seed.fundByCode.get("sadqa")!,
        toFundId: seed.fundByCode.get("umoomi")!,
        amountPaisa: 1_000_001,
      }),
    ).rejects.toThrow(URDU_REJECTIONS.negative);
  });

  it("Nazim transfer executes immediately; balances move", async () => {
    const seed = await seedBranch(db, "Nazim Transfer Jamia");
    const result = await requestTransfer(db, seed.nazim, {
      fromFundId: seed.fundByCode.get("sadqa")!,
      toFundId: seed.fundByCode.get("umoomi")!,
      amountPaisa: 250_000,
    });
    expect(result.status).toBe("approved");
    expect(await getFundBalanceById(db, seed.branchId, seed.fundByCode.get("sadqa")!)).toBe(750_000);
    expect(await getFundBalanceById(db, seed.branchId, seed.fundByCode.get("umoomi")!)).toBe(2_250_000);
    const entries = await listLedgerEntries(db, seed.branchId, { type: "transfer" });
    expect(entries).toHaveLength(2);
    expect(entries.every((e) => e.transferStatus === "approved")).toBe(true);
  });

  it("Accountant transfer stays PENDING (no money moves) until Nazim approves", async () => {
    const seed = await seedBranch(db, "Pending Jamia");
    const result = await requestTransfer(db, seed.accountant, {
      fromFundId: seed.fundByCode.get("sadqa")!,
      toFundId: seed.fundByCode.get("umoomi")!,
      amountPaisa: 250_000,
    });
    expect(result.status).toBe("pending");
    // Pending moves NOTHING.
    expect(await getFundBalanceById(db, seed.branchId, seed.fundByCode.get("sadqa")!)).toBe(1_000_000);
    expect(await getFundBalanceById(db, seed.branchId, seed.fundByCode.get("umoomi")!)).toBe(2_000_000);
    const pending = await listPendingTransfers(db, seed.branchId);
    expect(pending).toHaveLength(1);
    expect(pending[0].groupId).toBe(result.groupId);
    expect(pending[0].amountPaisa).toBe(250_000);

    // Only a Nazim (or Muhtamim) may approve.
    await expect(approveTransfer(db, seed.accountant, result.groupId)).rejects.toThrow();
    await approveTransfer(db, seed.nazim, result.groupId);
    expect(await getFundBalanceById(db, seed.branchId, seed.fundByCode.get("sadqa")!)).toBe(750_000);
    expect(await getFundBalanceById(db, seed.branchId, seed.fundByCode.get("umoomi")!)).toBe(2_250_000);
    expect(await listPendingTransfers(db, seed.branchId)).toHaveLength(0);
  });

  it("approving twice is rejected; cancelling removes the pending rows", async () => {
    const seed = await seedBranch(db, "Cancel Jamia");
    const first = await requestTransfer(db, seed.accountant, {
      fromFundId: seed.fundByCode.get("sadqa")!,
      toFundId: seed.fundByCode.get("umoomi")!,
      amountPaisa: 100_000,
    });
    await approveTransfer(db, seed.nazim, first.groupId);
    await expect(approveTransfer(db, seed.nazim, first.groupId)).rejects.toThrow();
    const second = await requestTransfer(db, seed.accountant, {
      fromFundId: seed.fundByCode.get("sadqa")!,
      toFundId: seed.fundByCode.get("umoomi")!,
      amountPaisa: 50_000,
    });
    await cancelTransfer(db, seed.muhtamim, second.groupId);
    expect(await listPendingTransfers(db, seed.branchId)).toHaveLength(0);
    // Only the approved transfer moved money: 1,000,000 − 100,000.
    expect(await getFundBalanceById(db, seed.branchId, seed.fundByCode.get("sadqa")!)).toBe(900_000);
  });

  it("while a transfer is pending, EVERY balance view agrees it moved nothing", async () => {
    // Integration (funds page vs masjid balances vs monthly committee
    // report vs consolidated report): all four read the same ledger
    // rows, so all four must exclude the pending legs — and all four
    // must count them once the Nazim approves.
    const seed = await seedBranch(db, "Agreement Jamia");
    const sadqaId = seed.fundByCode.get("sadqa")!;
    const umoomiId = seed.fundByCode.get("umoomi")!;
    const result = await requestTransfer(db, seed.accountant, {
      fromFundId: sadqaId,
      toFundId: umoomiId,
      amountPaisa: 250_000,
    });
    expect(result.status).toBe("pending");

    const now = new Date();
    const month = now.getMonth() + 1;
    const year = now.getFullYear();
    const byCode = (rows: { code?: string; fundCode?: string; balancePaisa?: number; closingPaisa?: number }[]) =>
      new Map(rows.map((r) => [(r.code ?? r.fundCode)!, r.balancePaisa ?? r.closingPaisa]));
    const masjidBalances = await getMasjidFundBalances(db, seed.branchId);
    const monthly = await getMonthlyFundReport(db, seed.branchId, month, year);
    const consolidated = await getConsolidatedCommitteeReport(db);
    const branchSection = consolidated.branches.find((b) => b.branchId === seed.branchId)!;
    const consolidatedByCode = new Map(
      [...branchSection.madrasa, ...branchSection.masjid].map((f) => [f.code, f.closingPaisa]),
    );

    // Pending: sadqa still 1,000,000 and umoomi still 2,000,000 everywhere.
    expect(await getFundBalanceById(db, seed.branchId, sadqaId)).toBe(1_000_000);
    expect(byCode(masjidBalances).get("sadqa")).toBe(1_000_000);
    expect(byCode(masjidBalances).get("umoomi")).toBe(2_000_000);
    expect(byCode(monthly).get("sadqa")).toBe(1_000_000);
    expect(byCode(monthly).get("umoomi")).toBe(2_000_000);
    expect(consolidatedByCode.get("sadqa")).toBe(1_000_000);
    expect(consolidatedByCode.get("umoomi")).toBe(2_000_000);

    // Approved: 250,000 moves in every view.
    await approveTransfer(db, seed.nazim, result.groupId);
    expect(await getFundBalanceById(db, seed.branchId, sadqaId)).toBe(750_000);
    expect(byCode(await getMasjidFundBalances(db, seed.branchId)).get("sadqa")).toBe(750_000);
    expect(byCode(await getMasjidFundBalances(db, seed.branchId)).get("umoomi")).toBe(2_250_000);
    expect(byCode(await getMonthlyFundReport(db, seed.branchId, month, year)).get("sadqa")).toBe(
      750_000,
    );
    expect(byCode(await getMonthlyFundReport(db, seed.branchId, month, year)).get("umoomi")).toBe(
      2_250_000,
    );
    const after = await getConsolidatedCommitteeReport(db);
    const afterSection = after.branches.find((b) => b.branchId === seed.branchId)!;
    const afterByCode = new Map(
      [...afterSection.madrasa, ...afterSection.masjid].map((f) => [f.code, f.closingPaisa]),
    );
    expect(afterByCode.get("sadqa")).toBe(750_000);
    expect(afterByCode.get("umoomi")).toBe(2_250_000);
  });
});

describe("ledger list filters", () => {
  it("filters by fund and type", async () => {
    const seed = await seedBranch(db, "Filter Jamia");
    await createLedgerEntry(db, seed.accountant, {
      fundId: seed.fundByCode.get("sadqa")!,
      type: "income",
      amountPaisa: 10_000,
    });
    await createLedgerEntry(db, seed.accountant, {
      fundId: seed.fundByCode.get("umoomi")!,
      type: "expense",
      amountPaisa: 5_000,
      purpose: "general",
    });
    const sadqaOnly = await listLedgerEntries(db, seed.branchId, {
      fundId: seed.fundByCode.get("sadqa")!,
    });
    expect(sadqaOnly).toHaveLength(1);
    const expenses = await listLedgerEntries(db, seed.branchId, { type: "expense" });
    expect(expenses).toHaveLength(1);
    expect(expenses[0].fundCode).toBe("umoomi");
  });
});
