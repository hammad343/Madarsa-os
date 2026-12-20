import { describe, expect, it } from "vitest";
import {
  attendancePercentage,
  computeNetPay,
  isAttendanceBelowThreshold,
} from "../calculations";

describe("computeNetPay (payroll)", () => {
  it("30000 - 1935 (attendance) - 5000 (advance) = 23065", () => {
    expect(computeNetPay({ baseSalary: 30000, attendanceDeduction: 1935, advanceDeduction: 5000 })).toBe(
      23065,
    );
  });

  it("no deductions returns the base salary", () => {
    expect(computeNetPay({ baseSalary: 30000 })).toBe(30000);
  });

  it("other deductions are subtracted too", () => {
    expect(
      computeNetPay({ baseSalary: 30000, attendanceDeduction: 1000, advanceDeduction: 2000, otherDeduction: 500 }),
    ).toBe(26500);
  });

  it("net pay never goes below zero", () => {
    expect(computeNetPay({ baseSalary: 5000, advanceDeduction: 9000 })).toBe(0);
  });
});

describe("attendancePercentage", () => {
  it("15 present / 5 absent = 75% (leave excluded)", () => {
    expect(attendancePercentage({ present: 15, absent: 5, leave: 0, halfDay: 0 })).toBe(75);
  });

  it("leave days do not count for or against", () => {
    expect(attendancePercentage({ present: 15, absent: 5, leave: 10, halfDay: 0 })).toBe(75);
  });

  it("half-day counts as half attendance", () => {
    // 14 present + 2 half-days = 15 attended out of 14 + 4 absent + 2 half-days = 20
    expect(attendancePercentage({ present: 14, absent: 4, leave: 0, halfDay: 2 })).toBe(75);
  });

  it("no counted days returns null (not 0%)", () => {
    expect(attendancePercentage({ present: 0, absent: 0, leave: 5, halfDay: 0 })).toBeNull();
  });

  it("100% when all present", () => {
    expect(attendancePercentage({ present: 20, absent: 0, leave: 0, halfDay: 0 })).toBe(100);
  });
});

describe("isAttendanceBelowThreshold", () => {
  it("exactly 75% is NOT flagged", () => {
    expect(isAttendanceBelowThreshold(75, 75)).toBe(false);
  });

  it("74.9% IS flagged", () => {
    expect(isAttendanceBelowThreshold(74.9, 75)).toBe(true);
  });

  it("null (no data) is not flagged", () => {
    expect(isAttendanceBelowThreshold(null, 75)).toBe(false);
  });
});
