import { beforeEach, describe, expect, it, vi } from "vitest";
import { createFakeDb } from "../helpers/fakeMongo";
import { cookieOf, makeReq, seedUser, PW } from "../helpers/api";
import { hashPassword } from "@/lib/password";

const fake = vi.hoisted(() => ({ db: null as unknown as ReturnType<typeof import("../helpers/fakeMongo").createFakeDb> }));
vi.mock("@/lib/mongo", () => ({ db: async () => fake.db }));
fake.db = createFakeDb();

import { POST as login } from "@/app/api/login/route";
import { GET as getHistory, PUT as putHistory, DELETE as delHistory } from "@/app/api/history/route";
import { GET as getReports, PUT as putReport } from "@/app/api/reports/route";
import { update } from "@/lib/store";

const PROV_PW = "ProvincePass9";
let prov: string, kh: string;
const signIn = async (account: string, password: string) => cookieOf(await login(makeReq("/api/login", { method: "POST", body: { account, password } })));
const put = (b: unknown, cookie = prov) => putHistory(makeReq("/api/history", { method: "PUT", cookie, body: b }));
const ALL0 = { manure: "0", compost: "0", crotalaria: "0", cowpea: "0", jackbean: "0", mungbean: "0", othergm: "0", biomass: "0" };

beforeEach(async () => {
  fake.db.reset(); vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(new Date("2026-11-20T03:00:00Z")); // ปีงบประมาณปัจจุบัน 2570 → นำเข้าได้ 2566–2569
  await seedUser(fake.db, "province", "province", undefined, { hash: await hashPassword(PROV_PW) });
  await seedUser(fake.db, "khunhan", "district", "ขุนหาญ");
  [prov, kh] = [await signIn("province", PROV_PW), await signIn("ขุนหาญ", PW)];
});

describe("/api/history (ยอดสรุปรายปี)", () => {
  it("เฉพาะจังหวัด", async () => {
    expect((await getHistory(makeReq("/api/history", { cookie: kh }))).status).toBe(403);
    expect((await put({ fy: 2569, rows: {} }, kh)).status).toBe(403);
  });

  it("บันทึกแล้วอ่านกลับได้ ช่องว่างนับเป็น 0 และอยู่ในรายงานรอบพิเศษ", async () => {
    const res = await put({ fy: 2569, rows: { ขุนหาญ: { manure: "1200.5", compost: 30 }, พยุห์: { manure: 5 } } });
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ ok: true, fy: 2569, saved: 2 });
    const g = await (await getHistory(makeReq("/api/history", { cookie: prov }))).json();
    expect(g).toMatchObject({ currentFy: 2570, fromFy: 2566, toFy: 2569 });
    expect(g.summaries["2569"]["ขุนหาญ"]).toMatchObject({ manure: 1200.5, compost: 30, biomass: 0 });
    const rows = await (await getReports(makeReq("/api/reports", { cookie: prov }))).json();
    expect(rows.filter((r: { round: number }) => r.round === 99)).toHaveLength(2);
    // บันทึกซ้ำ = แทนที่ ไม่เพิ่มแถว
    expect((await put({ fy: 2569, rows: { ขุนหาญ: { manure: 9 } } })).status).toBe(200);
    const g2 = await (await getHistory(makeReq("/api/history", { cookie: prov }))).json();
    expect(g2.summaries["2569"]["ขุนหาญ"].manure).toBe(9);
    expect(Object.keys(g2.summaries["2569"])).toHaveLength(2);
  });

  it("ปฏิเสธปีปัจจุบัน ปีเกินกรอบ 5 ปี อำเภอที่ไม่มี และตัวเลขเสีย", async () => {
    expect((await put({ fy: 2570, rows: { ขุนหาญ: { manure: 1 } } })).status).toBe(400);
    expect((await put({ fy: 2565, rows: { ขุนหาญ: { manure: 1 } } })).status).toBe(400);
    expect((await put({ fy: 2569, rows: { อำเภอลับ: { manure: 1 } } })).status).toBe(400);
    expect((await put({ fy: 2569, rows: { ขุนหาญ: { manure: -1 } } })).status).toBe(400);
    expect((await put({ fy: 2569, rows: { ขุนหาญ: { manure: "abc" } } })).status).toBe(400);
    expect((await put({ fy: 2569, rows: {} })).status).toBe(400);
  });

  it("กันยอดเบิ้ล: อำเภอที่มีรายงานรายเดือนของปีนั้นแล้ว นำเข้าซ้อนไม่ได้", async () => {
    await update("ขุนหาญ", "2025-12", 1, () => ({ district: "ขุนหาญ", month: "2025-12", round: 1, values: { manure: 10 }, reporter: { name: "a", position: "", phone: "" }, status: "submitted", updatedAt: "x" }));
    const res = await put({ fy: 2569, rows: { ขุนหาญ: { manure: 1 }, พยุห์: { manure: 2 } } });
    expect(res.status).toBe(409);
    expect((await put({ fy: 2569, rows: { พยุห์: { manure: 2 } } })).status).toBe(200);
  });

  it("กันยอดเบิ้ลอีกทาง: ปีที่มียอดสรุปแล้ว อำเภอส่งรายงานรายเดือนไม่ได้", async () => {
    await put({ fy: 2569, rows: { ขุนหาญ: { manure: 1 } } });
    const res = await putReport(makeReq("/api/reports", { method: "PUT", cookie: kh, body: { district: "ขุนหาญ", month: "2025-12", round: 1, values: ALL0, reporter: { name: "ส" }, status: "submitted" } }));
    expect(res.status).toBe(400);
    expect((await res.json()).error).toContain("ยอดสรุปรายปี");
  });

  it("ลบยอดสรุปของปีนั้นได้ โดยไม่แตะรายงานรายเดือน", async () => {
    await update("พยุห์", "2025-12", 1, () => ({ district: "พยุห์", month: "2025-12", round: 1, values: { manure: 3 }, reporter: { name: "a", position: "", phone: "" }, status: "submitted", updatedAt: "x" }));
    await put({ fy: 2569, rows: { ขุนหาญ: { manure: 1 } } });
    const res = await delHistory(makeReq("/api/history", { method: "DELETE", cookie: prov, body: { fy: 2569 } }));
    expect(await res.json()).toMatchObject({ ok: true, deleted: 1 });
    const rows = await (await getReports(makeReq("/api/reports", { cookie: prov }))).json();
    expect(rows).toHaveLength(1);
    expect(rows[0].round).toBe(1);
  });
});
