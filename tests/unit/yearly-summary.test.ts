import { beforeEach, describe, expect, it } from "vitest";
import { SUMMARY_ROUND, applyFiscalPeriods, fiscalRange, monthlyOnly, summaryFy, summaryMonth, type Report } from "@/lib/data";
import { aggregate } from "@/lib/summary";
import { budgetYearOfMonth } from "@/lib/retention";

beforeEach(() => applyFiscalPeriods([]));
const who = { name: "x", position: "", phone: "" };
const rep = (district: string, month: string, values: Record<string, number>, o: Partial<Report> = {}): Report =>
  ({ district, month, round: 1, values, reporter: who, status: "submitted", updatedAt: "2026-01-01T00:00:00Z", ...o });
const yearly = (district: string, fy: number, values: Record<string, number>) => rep(district, summaryMonth(fy), values, { round: SUMMARY_ROUND });
const KT = "กันทรลักษ์";

describe("ยอดสรุปรายปี (ไม่มีรายเดือน)", () => {
  it("เดือน/ปีแปลงไป-กลับได้ และอยู่ในปีงบประมาณเดียวกันตามกรอบ ต.ค.–ก.ย.", () => {
    for (const fy of [2566, 2567, 2569, 2570]) { expect(summaryFy(summaryMonth(fy))).toBe(fy); }
    expect(summaryMonth(2569)).toBe("2025-10");
    for (const fy of [2566, 2569]) expect(budgetYearOfMonth(summaryMonth(fy))).toBe(fy); // ระบบสำรอง/ลบข้อมูล 5 ปี นับยอดสรุปเข้าปีเดียวกัน
  });

  it("นับในยอดรวมและยอดแยกชนิดของปีนั้น แต่ไม่ขึ้นรายเดือนและไม่นับเป็นการส่งรายงาน", () => {
    const { from, to } = fiscalRange(2568);
    const a = aggregate([yearly(KT, 2568, { manure: 1000.5, compost: 200 })], from, to, 1);
    const r = a.rows.find(x => x.name === KT)!;
    expect(r.total).toBe(1200.5);
    expect(r.sums.manure).toBe(1000.5);
    expect(r.any).toBe(1);
    expect(r.sent).toBe(0);
    expect(a.months.every(m => r.byMonth[m] === null && r.got[m] === 0)).toBe(true);
  });

  it("ไม่ปนข้ามปี และไม่นับเมื่อดูช่วงที่เริ่มหลังต้นปี", () => {
    const rows = [yearly(KT, 2568, { manure: 500 })];
    const other = fiscalRange(2569), cur = fiscalRange(2568);
    expect(aggregate(rows, other.from, other.to, 1).rows.find(x => x.name === KT)!.total).toBe(0);
    const [y, m] = cur.from.split("-").map(Number), later = `${m === 12 ? y + 1 : y}-${String(m === 12 ? 1 : m + 1).padStart(2, "0")}`;
    expect(aggregate(rows, later, cur.to, 1).rows.find(x => x.name === KT)!.total).toBe(0);
  });

  it("รวมกับรายเดือนของอำเภออื่นในปีเดียวกันได้ และฉบับร่างไม่นับ", () => {
    const { from, to } = fiscalRange(2568);
    const a = aggregate([yearly(KT, 2568, { manure: 100 }), rep("ขุนหาญ", "2024-12", { manure: 7 }), { ...yearly("พยุห์", 2568, { manure: 999 }), status: "draft" }], from, to, 1);
    expect(a.rows.find(x => x.name === KT)!.total).toBe(100);
    expect(a.rows.find(x => x.name === "ขุนหาญ")!.total).toBe(7);
    expect(a.rows.find(x => x.name === "พยุห์")!.total).toBe(0);
  });

  it("monthlyOnly ตัดยอดสรุปออก", () => {
    expect(monthlyOnly([yearly(KT, 2568, {}), rep(KT, "2024-12", {})])).toHaveLength(1);
  });
});
