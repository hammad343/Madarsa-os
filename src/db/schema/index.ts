/**
 * Madrasa OS — Drizzle schema. ONE source of truth.
 *
 * Every table carries branch_id (multi-branch from day one). Amounts are
 * integer paisa. Fund separation rules live in src/lib/fund-rules.ts —
 * the schema stores the data, the rules module decides what may move.
 */
export * from "./enums";
export * from "./branches";
export * from "./users";
export * from "./funds";
export * from "./receipts";
export * from "./donors";
export * from "./students";
export * from "./attendance";
export * from "./fees";
export * from "./staff";
export * from "./hostel";
export * from "./wifaq";
export * from "./masjid";
export * from "./notices";
