import ExcelJS from "exceljs";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const mocks = vi.hoisted(() => ({ ok: true }));
vi.mock("@/lib/auth", () => ({
  requireSession: async () => mocks.ok ? { session: { username: "t", role: "district" } } : { res: new Response(JSON.stringify({ error: "กรุณาเข้าสู่ระบบใหม่" }), { status: 401 }) },
}));
import { POST } from "@/app/api/import/parse/route";

const post = (file?: Blob | string, name = "a.xlsx") => {
  const fd = new FormData();
  if (file !== undefined) fd.append("file", typeof file === "string" ? new Blob([file]) : file, name);
  return new NextRequest("http://localhost/api/import/parse", { method: "POST", body: fd });
};
async function xlsx(fill: (ws: ExcelJS.Worksheet) => void) {
  const wb = new ExcelJS.Workbook(); fill(wb.addWorksheet("Sheet1"));
  return new Blob([new Uint8Array(await wb.xlsx.writeBuffer())]);
}

beforeEach(() => { mocks.ok = true; });

describe("POST /api/import/parse", () => {
  it("ต้องล็อกอิน", async () => {
    mocks.ok = false;
    expect((await POST(post(await xlsx(ws => ws.addRow(["a"]))))).status).toBe(401);
  });
  it("อ่าน xlsx เป็นตาราง: ตัวเลข สูตร และข้อความ", async () => {
    const f = await xlsx(ws => { ws.addRow(["ปุ๋ยคอก", 12.5]); const r = ws.addRow(["ปุ๋ยหมัก"]); r.getCell(2).value = { formula: "5+5", result: 10 }; });
    const res = await POST(post(f));
    expect(res.status).toBe(200);
    expect((await res.json()).rows).toEqual([["ปุ๋ยคอก", "12.5"], ["ปุ๋ยหมัก", "10"]]);
  });
  it("ปฏิเสธไฟล์ที่ไม่ใช่ xlsx / ไม่มีไฟล์ / ใหญ่เกิน", async () => {
    expect((await POST(post("not a zip"))).status).toBe(400);
    expect((await POST(post())).status).toBe(400);
    expect((await POST(post(new Blob([new Uint8Array(2 * 1024 * 1024 + 1)])))).status).toBe(413);
  });
  it("ไฟล์ xlsx เสียหาย → 400 ไม่ล้ม", async () => {
    const bad = new Blob([new Uint8Array([0x50, 0x4b, 1, 2, 3, 4, 5, 6])]);
    expect((await POST(post(bad))).status).toBe(400);
  });
  it("ไฟล์ว่าง → 400", async () => {
    expect((await POST(post(await xlsx(() => {})))).status).toBe(400);
  });
});
