import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { Db } from "@/db";
import { attendance, feeBills, feeHeads, feePayments, hifzEntries, students } from "@/db/schema";
import { createStudent, getStudent, getStudentDetail, listClasses, listStudents, updateStudent } from "../students";
import { todayIsoDate } from "../madrasa-helpers";
import { makeTestDb, seedBase, type SeedBase } from "./test-db";

describe("students (module C)", () => {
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
      .values({
        branchId: seed.branchId,
        classId: seed.classHifzId,
        name: "Ali Ahmed",
        fatherName: "Ahmed Khan",
        guardianPhone: "03206440633",
        dob: "2015-03-10",
        bForm: "35202-1234567-1",
        address: "Street 1, Multan",
        isMustahiq: true,
      })
      .returning({ id: students.id });
    const [bilal] = await t.db
      .insert(students)
      .values({
        branchId: seed.branchId,
        classId: seed.classDarjaId,
        name: "Bilal Hussain",
        fatherName: "Hussain Ali",
        guardianPhone: "03001234567",
        dob: "2014-06-20",
        bForm: "35202-7654321-2",
        address: "Street 2, Multan",
        isMustahiq: false,
      })
      .returning({ id: students.id });
    aliId = ali.id;
    bilalId = bilal.id;
  });

  afterEach(async () => {
    await pool.end();
  });

  it("muhtamim sees all students with full sensitive fields", async () => {
    const rows = await listStudents(seed.muhtamim);
    expect(rows.map((r) => r.name).sort()).toEqual(["Ali Ahmed", "Bilal Hussain"]);
    const ali = rows.find((r) => r.id === aliId)!;
    expect(ali.dob).toBe("2015-03-10");
    expect(ali.bForm).toBe("35202-1234567-1");
    expect(ali.address).toBe("Street 1, Multan");
  });

  it("ustad sees ONLY assigned students and NEVER receives B-Form / DOB / address", async () => {
    const rows = await listStudents(seed.ustad);
    expect(rows.map((r) => r.name)).toEqual(["Ali Ahmed"]);
    const ali = rows[0];
    expect(ali.dob).toBeNull();
    expect(ali.bForm).toBeNull();
    expect(ali.address).toBeNull();
    // Non-sensitive fields still arrive.
    expect(ali.fatherName).toBe("Ahmed Khan");
    expect(ali.guardianPhone).toBe("03206440633");
  });

  it("ustad cannot read another class's student, even by id", async () => {
    await expect(getStudent(seed.ustad, bilalId)).rejects.toThrow();
    // ...and the detail endpoint enforces the same rule.
    await expect(getStudentDetail(seed.ustad, bilalId)).rejects.toThrow();
  });

  it("ustad cannot create or edit students", async () => {
    await expect(createStudent(seed.ustad, { name: "Nope" })).rejects.toThrow();
    await expect(updateStudent(seed.ustad, aliId, { name: "Nope" })).rejects.toThrow();
  });

  it("create validates: name is required", async () => {
    await expect(createStudent(seed.muhtamim, { name: "" })).rejects.toThrow("نام ضروری ہے۔");
    await expect(createStudent(seed.muhtamim, { name: "Usman", classId: 9999 })).rejects.toThrow();
  });

  it("create + update round-trip (muhtamim)", async () => {
    const created = await createStudent(seed.muhtamim, {
      name: "Usman Tariq",
      classId: seed.classHifzId,
      fatherName: "Tariq Aziz",
      isMustahiq: false,
    });
    expect(created.name).toBe("Usman Tariq");
    expect(created.classId).toBe(seed.classHifzId);
    const updated = await updateStudent(seed.muhtamim, created.id, { isMustahiq: true, notes: "new" });
    expect(updated.isMustahiq).toBe(true);
    expect(updated.notes).toBe("new");
  });

  it("listClasses: ustad sees only assigned classes", async () => {
    expect((await listClasses(seed.muhtamim)).map((c) => c.name).sort()).toEqual(["Darja-e-Ula", "Hifz"]);
    expect((await listClasses(seed.ustad)).map((c) => c.name)).toEqual(["Hifz"]);
  });

  it("student detail shows Hifz progress + attendance % + fee status", async () => {
    const today = todayIsoDate();
    // Hifz: 2 sabaq + 1 manzil for Ali.
    await db.insert(hifzEntries).values([
      { branchId: seed.branchId, studentId: aliId, date: today, type: "sabaq", markedById: seed.ustad.id },
      { branchId: seed.branchId, studentId: aliId, date: today, type: "sabaq", markedById: seed.ustad.id },
      { branchId: seed.branchId, studentId: aliId, date: today, type: "manzil", markedById: seed.ustad.id },
    ]);
    // Attendance this month: 1 present row → 100% (single counted day).
    await db.insert(attendance).values([
      { branchId: seed.branchId, classId: seed.classHifzId, studentId: aliId, date: today, status: "present", markedById: seed.ustad.id },
    ]);
    // Fee: one Rs 2,000 bill, Rs 500 paid.
    const [head] = await db
      .insert(feeHeads)
      .values({ branchId: seed.branchId, name: "Monthly", amountPaisa: 200000 })
      .returning({ id: feeHeads.id });
    const [bill] = await db
      .insert(feeBills)
      .values({ branchId: seed.branchId, studentId: aliId, feeHeadId: head.id, month: 12, year: 2026, amountPaisa: 200000 })
      .returning({ id: feeBills.id });
    await db.insert(feePayments).values({
      branchId: seed.branchId,
      feeBillId: bill.id,
      studentId: aliId,
      amountPaisa: 50000,
    });

    const detail = await getStudentDetail(seed.muhtamim, aliId);
    expect(detail.hifz).toEqual({ sabaq: 2, sabqi: 0, manzil: 1, total: 3 });
    expect(detail.attendanceThisMonth).toBe(100); // single present row this month
    expect(detail.fees.billedPaisa).toBe(200000);
    expect(detail.fees.paidPaisa).toBe(50000);
    expect(detail.fees.duePaisa).toBe(150000);
    expect(detail.fees.unpaidBills).toBe(1);
  });
});
