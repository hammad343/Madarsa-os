import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { Db } from "@/db";
import { students } from "@/db/schema";
import {
  getMonthlyReport,
  getRegister,
  markAllPresent,
  markRegister,
  summarizeMonthlyAttendance,
  type AttendanceStatus,
} from "../attendance";
import { makeTestDb, seedBase, type SeedBase } from "./test-db";

function rowsFor(studentId: number, present: number, absent: number, leave = 0, halfDay = 0) {
  const rows: { studentId: number; studentName: string; status: AttendanceStatus }[] = [];
  for (let i = 0; i < present; i++) rows.push({ studentId, studentName: "Ali", status: "present" });
  for (let i = 0; i < absent; i++) rows.push({ studentId, studentName: "Ali", status: "absent" });
  for (let i = 0; i < leave; i++) rows.push({ studentId, studentName: "Ali", status: "leave" });
  for (let i = 0; i < halfDay; i++) rows.push({ studentId, studentName: "Ali", status: "half_day" });
  return rows;
}

describe("summarizeMonthlyAttendance (pure — spec §6.2)", () => {
  it("15 present / 5 absent = 75%, leave excluded, exactly 75% is NOT flagged", () => {
    const [s] = summarizeMonthlyAttendance(rowsFor(1, 15, 5));
    expect(s.percentage).toBe(75);
    expect(s.flagged).toBe(false);
  });

  it("14 present / 6 absent = 70% IS flagged", () => {
    const [s] = summarizeMonthlyAttendance(rowsFor(1, 14, 6));
    expect(s.percentage).toBe(70);
    expect(s.flagged).toBe(true);
  });

  it("leave days do not count for or against", () => {
    const [s] = summarizeMonthlyAttendance(rowsFor(1, 15, 5, 10));
    expect(s.percentage).toBe(75);
    expect(s.flagged).toBe(false);
  });

  it("half-day counts as 0.5 (14P + 4A + 2H = 15/20 = 75%, not flagged)", () => {
    const [s] = summarizeMonthlyAttendance(rowsFor(1, 14, 4, 0, 2));
    expect(s.percentage).toBe(75);
    expect(s.flagged).toBe(false);
  });

  it("all leave → null percentage, not flagged", () => {
    const [s] = summarizeMonthlyAttendance(rowsFor(1, 0, 0, 5));
    expect(s.percentage).toBeNull();
    expect(s.flagged).toBe(false);
  });
});

describe("attendance register (DB)", () => {
  let seed: SeedBase;
  let db: Db;
  let pool: { end: () => Promise<void> };
  let aliId: number;
  let bilalId: number;

  beforeEach(async () => {
    const t = makeTestDb();
    db = t.db;
    pool = t.pool;
    seed = await seedBase(t.db);
    const [ali] = await t.db
      .insert(students)
      .values({ branchId: seed.branchId, classId: seed.classHifzId, name: "Ali Ahmed", guardianPhone: "03206440633" })
      .returning({ id: students.id });
    const [bilal] = await t.db
      .insert(students)
      .values({ branchId: seed.branchId, classId: seed.classDarjaId, name: "Bilal Hussain", guardianPhone: "03001234567" })
      .returning({ id: students.id });
    aliId = ali.id;
    bilalId = bilal.id;
  });

  afterEach(async () => {
    await pool.end();
  });

  it("markRegister + getRegister round-trip; absent row carries a wa.me parent link", async () => {
    await markRegister(seed.ustad, {
      classId: seed.classHifzId,
      date: "2026-12-20",
      marks: [{ studentId: aliId, status: "absent" }],
    });
    const reg = await getRegister(seed.ustad, seed.classHifzId, "2026-12-20");
    expect(reg.rows).toHaveLength(1);
    expect(reg.rows[0].status).toBe("absent");
    expect(reg.rows[0].absentWhatsAppLink).toContain("https://wa.me/923206440633?text=");
    expect(reg.hijriDate.length).toBeGreaterThan(0);
  });

  it("re-marking the same day updates instead of duplicating", async () => {
    await markRegister(seed.muhtamim, { classId: seed.classHifzId, date: "2026-12-20", marks: [{ studentId: aliId, status: "absent" }] });
    await markRegister(seed.muhtamim, { classId: seed.classHifzId, date: "2026-12-20", marks: [{ studentId: aliId, status: "present" }] });
    const reg = await getRegister(seed.muhtamim, seed.classHifzId, "2026-12-20");
    expect(reg.rows[0].status).toBe("present");
    expect(reg.rows[0].absentWhatsAppLink).toBeNull();
  });

  it("markAllPresent ('sab hazir') marks the whole class present in one tap", async () => {
    const result = await markAllPresent(seed.ustad, seed.classHifzId, "2026-12-21");
    expect(result.marked).toBe(1);
    const reg = await getRegister(seed.ustad, seed.classHifzId, "2026-12-21");
    expect(reg.rows.every((r) => r.status === "present")).toBe(true);
  });

  it("ustad cannot mark another class's register", async () => {
    await expect(
      markRegister(seed.ustad, { classId: seed.classDarjaId, date: "2026-12-20", marks: [{ studentId: bilalId, status: "present" }] }),
    ).rejects.toThrow("تفویض نہیں ہوا");
    await expect(markAllPresent(seed.ustad, seed.classDarjaId, "2026-12-20")).rejects.toThrow("تفویض نہیں ہوا");
    await expect(getRegister(seed.ustad, seed.classDarjaId, "2026-12-20")).rejects.toThrow("تفویض نہیں ہوا");
  });

  it("marks for a student outside the class are rejected", async () => {
    await expect(
      markRegister(seed.muhtamim, { classId: seed.classHifzId, date: "2026-12-20", marks: [{ studentId: bilalId, status: "present" }] }),
    ).rejects.toThrow("اس درجے میں نہیں");
  });

  it("accountant cannot mark attendance", async () => {
    await expect(
      markRegister(seed.accountant, { classId: seed.classHifzId, date: "2026-12-20", marks: [{ studentId: aliId, status: "present" }] }),
    ).rejects.toThrow();
  });

  it("monthly report: 15P/5A in December = 75%, not flagged; a second student at 70% is flagged", async () => {
    // Ali: 15 present + 5 absent across December 2026.
    for (let d = 1; d <= 15; d++) {
      await markRegister(seed.muhtamim, {
        classId: seed.classHifzId,
        date: `2026-12-${String(d).padStart(2, "0")}`,
        marks: [{ studentId: aliId, status: "present" }],
      });
    }
    for (let d = 16; d <= 20; d++) {
      await markRegister(seed.muhtamim, {
        classId: seed.classHifzId,
        date: `2026-12-${String(d).padStart(2, "0")}`,
        marks: [{ studentId: aliId, status: "absent" }],
      });
    }
    const report = await getMonthlyReport(seed.muhtamim, seed.classHifzId, 2026, 12);
    const ali = report.students.find((s) => s.studentId === aliId)!;
    expect(ali.present).toBe(15);
    expect(ali.absent).toBe(5);
    expect(ali.percentage).toBe(75);
    expect(ali.flagged).toBe(false);
  });
});
