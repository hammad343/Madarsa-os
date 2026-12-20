import { describe, expect, it } from "vitest";
import {
  buildAttendanceSummary,
  buildPeiraCsv,
  buildPeiraText,
  computeFundMonthlyReport,
  consolidateReports,
  reportReconciles,
  sumFundReports,
  type FundInfo,
  type FundReportEntry,
} from "../reports";
import { buildWifaqFormData, maskWifaqForUstad, missingWifaqFields, waMeLink } from "../wifaq";

const zakatFund: FundInfo = {
  id: 1,
  code: "zakat",
  nameUr: "زکوٰۃ",
  kind: "madrasa",
  openingBalancePaisa: 5000000, // Rs 50,000
};

function entry(fundId: number, type: "income" | "expense" | "transfer", amountPaisa: number, date: string): FundReportEntry {
  return { fundId, type, amountPaisa, date: new Date(date) };
}

describe("computeFundMonthlyReport — balances reconcile", () => {
  it("opening + income − expense = closing (incl. pre-month entries)", () => {
    const entries = [
      entry(1, "income", 1000000, "2026-11-15"), // before December → opening
      entry(1, "income", 500000, "2026-12-05"),
      entry(1, "expense", 200000, "2026-12-10"), // Rs 2,000 fee waiver
      entry(1, "expense", 999999, "2027-01-02"), // next month — excluded
      entry(2, "income", 777777, "2026-12-05"), // other fund — excluded
    ];
    const report = computeFundMonthlyReport(zakatFund, entries, 12, 2026);
    // opening: 50,000 + 10,000 = 60,000 Rs; income 5,000; expense 2,000; closing 63,000
    expect(report.openingPaisa).toBe(6000000);
    expect(report.incomePaisa).toBe(500000);
    expect(report.expensePaisa).toBe(200000);
    expect(report.closingPaisa).toBe(6300000);
    expect(reportReconciles(report)).toBe(true);
    expect(report.openingPaisa + report.incomePaisa - report.expensePaisa).toBe(report.closingPaisa);
  });

  it("zakat fee waiver: 50,000 − 2,000 = 48,000 (spec §6.3)", () => {
    const entries = [entry(1, "expense", 200000, "2026-12-10")];
    const report = computeFundMonthlyReport(zakatFund, entries, 12, 2026);
    expect(report.openingPaisa).toBe(5000000);
    expect(report.closingPaisa).toBe(4800000);
  });

  it("no entries: closing equals opening", () => {
    const report = computeFundMonthlyReport(zakatFund, [], 12, 2026);
    expect(report.closingPaisa).toBe(5000000);
    expect(reportReconciles(report)).toBe(true);
  });

  it("pending transfer legs are excluded — in-month AND from the opening", () => {
    const entries: FundReportEntry[] = [
      // Pending legs dated in November: must NOT enter the opening.
      { fundId: 1, type: "expense", amountPaisa: 300000, date: new Date("2026-11-20"), transferGroupId: "pending:nov" },
      // Pending legs dated in December: must NOT enter income/expense.
      { fundId: 1, type: "expense", amountPaisa: 250000, date: new Date("2026-12-05"), transferGroupId: "pending:dec" },
      // Same legs once approved DO count.
      { fundId: 1, type: "income", amountPaisa: 100000, date: new Date("2026-12-06"), transferGroupId: "ok-1" },
    ];
    const report = computeFundMonthlyReport(zakatFund, entries, 12, 2026);
    expect(report.openingPaisa).toBe(5000000);
    expect(report.incomePaisa).toBe(100000);
    expect(report.expensePaisa).toBe(0);
    expect(report.closingPaisa).toBe(5100000);
    expect(reportReconciles(report)).toBe(true);
  });
});

describe("sumFundReports", () => {
  it("sums opening/income/expense/closing across funds", () => {
    const totals = sumFundReports([
      { fundId: 1, fundCode: "zakat", fundNameUr: "زکوٰۃ", kind: "madrasa", openingPaisa: 100, incomePaisa: 50, expensePaisa: 20, closingPaisa: 130 },
      { fundId: 2, fundCode: "umoomi", fundNameUr: "عمومی", kind: "madrasa", openingPaisa: 200, incomePaisa: 0, expensePaisa: 30, closingPaisa: 170 },
    ]);
    expect(totals).toEqual({ openingPaisa: 300, incomePaisa: 50, expensePaisa: 50, closingPaisa: 300 });
  });
});

describe("buildAttendanceSummary — spec §6.2", () => {
  const rowsFor = (present: number, absent: number, leave: number) => {
    const rows: { studentId: number; studentName: string; className: string | null; status: string }[] = [];
    for (let i = 0; i < present; i++) rows.push({ studentId: 1, studentName: "طالب", className: "حفظ", status: "present" });
    for (let i = 0; i < absent; i++) rows.push({ studentId: 1, studentName: "طالب", className: "حفظ", status: "absent" });
    for (let i = 0; i < leave; i++) rows.push({ studentId: 1, studentName: "طالب", className: "حفظ", status: "leave" });
    return rows;
  };

  it("15 present / 5 absent = 75%, NOT flagged (exactly 75% passes)", () => {
    const [row] = buildAttendanceSummary(rowsFor(15, 5, 0));
    expect(row.percentage).toBe(75);
    expect(row.flagged).toBe(false);
  });

  it("leave days are excluded from the %", () => {
    const [row] = buildAttendanceSummary(rowsFor(15, 5, 10));
    expect(row.percentage).toBe(75);
  });

  it("14 present / 6 absent = 70%, flagged", () => {
    const [row] = buildAttendanceSummary(rowsFor(14, 6, 0));
    expect(row.percentage).toBe(70);
    expect(row.flagged).toBe(true);
  });
});

describe("consolidateReports — masjid stays separate (spec §6.4)", () => {
  it("masjid balance Rs 18,968 never enters madrasa totals", () => {
    const consolidated = consolidateReports([
      {
        branchId: 1,
        branchName: "Branch 1",
        funds: [
          { fundId: 1, fundCode: "zakat", fundNameUr: "زکوٰۃ", kind: "madrasa", openingPaisa: 5000000, incomePaisa: 0, expensePaisa: 0, closingPaisa: 5000000 },
          { fundId: 6, fundCode: "masjid_umoomi", fundNameUr: "مسجد عمومی", kind: "masjid", openingPaisa: 1896800, incomePaisa: 0, expensePaisa: 0, closingPaisa: 1896800 },
        ],
      },
      {
        branchId: 2,
        branchName: "Branch 2",
        funds: [
          { fundId: 11, fundCode: "zakat", fundNameUr: "زکوٰۃ", kind: "madrasa", openingPaisa: 1000000, incomePaisa: 0, expensePaisa: 0, closingPaisa: 1000000 },
        ],
      },
    ]);
    expect(consolidated.madrasaTotals.closingPaisa).toBe(6000000);
    expect(consolidated.masjidTotals.closingPaisa).toBe(1896800);
    expect(consolidated.totalsByFund["masjid_umoomi"].closingPaisa).toBe(1896800);
    expect(consolidated.totalsByFund["zakat"].closingPaisa).toBe(6000000);
  });
});

describe("PEIRA export", () => {
  const data = {
    madrasaName: "جامعہ قاسم العلوم",
    branchName: "جامعہ قاسم العلوم، ملتان",
    city: "ملتان",
    reportDate: "2026-12-20",
    funds: [
      { fundId: 1, fundCode: "zakat" as const, fundNameUr: "زکوٰۃ", kind: "madrasa" as const, openingPaisa: 5000000, incomePaisa: 0, expensePaisa: 200000, closingPaisa: 4800000 },
    ],
    students: [
      { name: "احمد", className: "حفظ", fatherName: "محمد", guardianPhone: "03001234567", isMustahiq: true, admissionDate: "2026-01-05", status: "active" },
    ],
  };

  it("CSV contains the expected student columns", () => {
    const csv = buildPeiraCsv(data);
    for (const col of ["نام", "درجہ", "والد کا نام", "سرپرست فون", "مستحق", "داخلہ تاریخ", "حیثیت"]) {
      expect(csv).toContain(col);
    }
    expect(csv).toContain("احمد");
    expect(csv).toContain("زکوٰۃ");
  });

  it("text export contains profile, funds summary and student list", () => {
    const text = buildPeiraText(data);
    expect(text).toContain("جامعہ قاسم العلوم");
    expect(text).toContain("زکوٰۃ");
    expect(text).toContain("احمد");
    expect(text).toContain("48000"); // closing Rs 48,000
  });
});

describe("Wifaq missing-info checklist", () => {
  const base = {
    id: 1,
    name: "احمد",
    className: "حفظ",
    fatherName: "محمد",
    guardianPhone: "03001234567",
    dob: "2015-03-02",
    bForm: "35202-1234567-1",
    address: "ملتان",
    isMustahiq: true,
  };

  it("flags exactly the missing B-Form (and nothing else)", () => {
    const missing = missingWifaqFields({ ...base, bForm: null });
    expect(missing).toEqual([{ key: "bForm", labelUr: "ب فارم نمبر" }]);
  });

  it("complete student has an empty checklist", () => {
    expect(missingWifaqFields(base)).toEqual([]);
    expect(buildWifaqFormData(base, "registration").complete).toBe(true);
  });

  it("lists every missing field when several are absent", () => {
    const missing = missingWifaqFields({ ...base, dob: null, address: "", guardianPhone: null });
    expect(missing.map((m) => m.key)).toEqual(["guardianPhone", "dob", "address"]);
  });

  it("Ustad masking hides B-Form / DOB / address (service layer)", () => {
    const { snapshot } = buildWifaqFormData(base, "exam", { examYear: 1447 });
    const masked = maskWifaqForUstad(snapshot);
    expect(masked.bForm).toBe("****");
    expect(masked.dob).toBe("****");
    expect(masked.address).toBe("****");
    expect(masked.studentName).toBe("احمد"); // name stays visible
  });

  it("wa.me link carries the guardian phone + encoded message", () => {
    const link = waMeLink("03001234567", "وفاق فارم");
    expect(link).not.toBeNull();
    expect(link!.startsWith("https://wa.me/923001234567?text=")).toBe(true);
    expect(link).toContain(encodeURIComponent("وفاق فارم"));
    expect(waMeLink(null, "وفاق فارم")).toBeNull();
  });
});
