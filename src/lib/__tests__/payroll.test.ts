import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { newDb } from "pg-mem";
import {
  absentDaysForDeduction,
  computeAbsenceDeductionPaisa,
  computePayroll,
  countStaffAttendance,
  validateSalaryPayment,
} from "../payroll";
import { computeFundBalance } from "../ledger";

describe("computeAbsenceDeductionPaisa", () => {
  it("Rs 30,000, 2 absent days in a 31-day month = Rs 1,935 (spec example)", () => {
    expect(computeAbsenceDeductionPaisa(3000000, 2, 31)).toBe(193500);
  });

  it("no absent days = no deduction", () => {
    expect(computeAbsenceDeductionPaisa(3000000, 0, 31)).toBe(0);
  });

  it("floors to whole rupees", () => {
    // 30000 * 1 / 31 = 967.74… Rs → 967 Rs
    expect(computeAbsenceDeductionPaisa(3000000, 1, 31)).toBe(96700);
  });
});

describe("computePayroll — spec §6.1 verified number", () => {
  it("30000 − 1935 − 5000 = 23065", () => {
    const result = computePayroll({
      baseSalaryPaisa: 3000000,
      absentDays: 2,
      daysInMonthCount: 31,
      advanceRecoverPaisa: 500000,
    });
    expect(result.attendanceDeductionPaisa).toBe(193500);
    expect(result.advanceDeductionPaisa).toBe(500000);
    expect(result.netPayPaisa).toBe(2306500); // Rs 23,065
  });

  it("no deductions returns the base salary", () => {
    expect(
      computePayroll({ baseSalaryPaisa: 3000000, absentDays: 0, daysInMonthCount: 30, advanceRecoverPaisa: 0 })
        .netPayPaisa,
    ).toBe(3000000);
  });

  it("net pay never goes below zero", () => {
    expect(
      computePayroll({
        baseSalaryPaisa: 500000,
        absentDays: 0,
        daysInMonthCount: 30,
        advanceRecoverPaisa: 900000,
      }).netPayPaisa,
    ).toBe(0);
  });
});

describe("countStaffAttendance / absentDaysForDeduction", () => {
  it("half-days count as 0.5 absent day; leave never counts", () => {
    const counts = countStaffAttendance([
      { status: "present" },
      { status: "present" },
      { status: "absent" },
      { status: "half_day" },
      { status: "leave" },
      { status: "leave" },
    ]);
    expect(counts).toEqual({ present: 2, absent: 1, leave: 2, halfDay: 1 });
    expect(absentDaysForDeduction(counts)).toBe(1.5);
  });
});

describe("validateSalaryPayment — zakat lock (spec §4 #1)", () => {
  it("REJECTS salary from zakat (Urdu reason names zakat)", () => {
    const r = validateSalaryPayment("zakat", 10000000, 2306500);
    expect(r.allowed).toBe(false);
    expect(r.reasonUr).toContain("زکوٰۃ");
    expect(r.reasonUr).toContain("تنخواہ");
  });

  it("REJECTS salary from the Tameer fund", () => {
    expect(validateSalaryPayment("tameerat", 10000000, 2306500).allowed).toBe(false);
  });

  it("ALLOWS salary from Umoomi with enough balance", () => {
    expect(validateSalaryPayment("umoomi", 10000000, 2306500).allowed).toBe(true);
  });

  it("REJECTS salary when the fund balance is too low (no negative funds)", () => {
    const r = validateSalaryPayment("umoomi", 100000, 2306500);
    expect(r.allowed).toBe(false);
  });
});

describe("computeFundBalance (ledger helper used by payroll)", () => {
  it("opening + income − expense, per fund only", () => {
    const entries = [
      { fundId: 1, type: "income" as const, amountPaisa: 500000 },
      { fundId: 1, type: "expense" as const, amountPaisa: 200000 },
      { fundId: 2, type: "income" as const, amountPaisa: 999999 },
    ];
    expect(computeFundBalance(1000000, entries, 1)).toBe(1300000);
  });
});

describe("payroll tables (pg-mem, real migration)", () => {
  it("staff / advances / payroll / hostel / wifaq rows insert cleanly", () => {
    const migrationDir = join(__dirname, "..", "..", "..", "drizzle");
    const files = readdirSync(migrationDir).filter((f) => f.endsWith(".sql"));
    const db = newDb();
    for (const file of files.sort()) {
      const raw = readFileSync(join(migrationDir, file), "utf8");
      const sql = raw.replace(
        /DO \$\$ BEGIN\s+(ALTER TABLE[^;]+;)\s*EXCEPTION[\s\S]*?END \$\$;/g,
        "$1",
      );
      db.public.none(sql);
    }
    const branch = db.public.one(
      `insert into branches (name, city) values ('Test Jamia', 'Multan') returning id`,
    );
    const member = db.public.one(
      `insert into staff (branch_id, name, role, salary_paisa) values (${branch.id}, 'Test Ustad', 'ustad', 3000000) returning id`,
    );
    db.public.none(
      `insert into salary_advances (branch_id, staff_id, amount_paisa, date) values (${branch.id}, ${member.id}, 500000, '2026-12-01')`,
    );
    const row = db.public.one(
      `insert into payroll (branch_id, staff_id, month, year, base_salary_paisa, attendance_deduction_paisa, advance_deduction_paisa, net_pay_paisa)
       values (${branch.id}, ${member.id}, 12, 2026, 3000000, 193500, 500000, 2306500) returning id`,
    );
    expect(row.id).toBeGreaterThan(0);
    const saved = db.public.one(`select net_pay_paisa from payroll where id = ${row.id}`);
    expect(saved.net_pay_paisa).toBe(2306500);

    const room = db.public.one(
      `insert into hostel_rooms (branch_id, room_no, capacity) values (${branch.id}, 'A-1', 4) returning id`,
    );
    expect(room.id).toBeGreaterThan(0);
    const student = db.public.one(
      `insert into students (branch_id, name, is_mustahiq) values (${branch.id}, 'Test Talib', true) returning id`,
    );
    const assignment = db.public.one(
      `insert into hostel_assignments (branch_id, student_id, room_id, start_date) values (${branch.id}, ${student.id}, ${room.id}, '2026-12-01') returning id`,
    );
    expect(assignment.id).toBeGreaterThan(0);
    const form = db.public.one(
      `insert into wifaq_forms (branch_id, student_id, form_type, missing_fields, data_snapshot) values (${branch.id}, ${student.id}, 'registration', '[]', '{}') returning id`,
    );
    expect(form.id).toBeGreaterThan(0);
  });
});
