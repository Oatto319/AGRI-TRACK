import { NextRequest, NextResponse, connection } from "next/server";
import { DISTRICTS, bkkDate, cfgOf, fiscalYearOf, isSummary, summaryFy, summaryMonth, SUMMARY_ROUND, type Report } from "@/lib/data";
import { parseAmount } from "@/lib/data/validate";
import { forbidden, requireSession } from "@/lib/auth";
import { writeLock } from "@/lib/retention-guard";
import { budgetYearOfDate, oldestKeptFy } from "@/lib/retention";
import { ConflictError, deleteYearlySummaries, readAll, readSettings, update } from "@/lib/store";

// ข้อมูลปุ๋ยย้อนหลังที่มีเฉพาะ "ยอดรวมทั้งปี" (ไม่มีรายเดือน) · เฉพาะจังหวัด
// เก็บเป็นรายงานรอบพิเศษ (SUMMARY_ROUND) ในตาราง reports จึงอยู่ในระบบสำรอง/ลบข้อมูล 5 ปีเหมือนข้อมูลอื่น
// รับเฉพาะปีงบประมาณย้อนหลังที่ยังอยู่ในกรอบเก็บข้อมูล (ปีที่เก่ากว่านั้นจะทำให้ระบบล็อกให้ export ทันที) และไม่ใช่ปีปัจจุบัน (ปีปัจจุบันให้อำเภอรายงานรายเดือน)
const NO_STORE = { "Cache-Control": "no-store" };
const bad = (m: string, status = 400) => NextResponse.json({ error: m }, { status, headers: NO_STORE });
const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const allowedYears = () => { const cur = budgetYearOfDate(bkkDate()); return { cur, from: oldestKeptFy(cur), to: cur - 1 }; };

export async function GET(req: NextRequest) {
  await connection();
  const auth = await requireSession(req);
  if ("res" in auth) return auth.res;
  if (auth.session.role !== "province") return forbidden("เฉพาะเจ้าหน้าที่จังหวัดเท่านั้น");
  try {
    const { cur, from, to } = allowedYears(), rows = await readAll();
    const summaries: Record<string, Record<string, Record<string, number>>> = {}, monthly: Record<string, string[]> = {};
    const settings = await readSettings(); cfgOf(settings);
    for (const r of rows) {
      if (r.status !== "submitted") continue;
      if (isSummary(r)) { const fy = String(summaryFy(r.month)); (summaries[fy] ??= {})[r.district] = Object.fromEntries(Object.entries(r.values).filter(([, v]) => typeof v === "number")) as Record<string, number>; }
      else { const fy = String(fiscalYearOf(r.month)); if (!(monthly[fy] ??= []).includes(r.district)) monthly[fy].push(r.district); }
    }
    return NextResponse.json({ currentFy: cur, fromFy: from, toFy: to, summaries, monthly }, { headers: NO_STORE });
  } catch (e) { console.error("[history]", e); return bad("โหลดข้อมูลไม่สำเร็จ กรุณาลองใหม่อีกครั้ง", 500); }
}

// PUT { fy, rows: { <อำเภอ>: { <คีย์ช่องปุ๋ย>: ตัวเลข } } } : บันทึก/แทนที่ยอดสรุปรายปีของอำเภอที่ส่งมา (อำเภอที่ไม่ส่งมาไม่ถูกแตะ)
export async function PUT(req: NextRequest) {
  const auth = await requireSession(req);
  if ("res" in auth) return auth.res;
  if (auth.session.role !== "province") return forbidden("เฉพาะเจ้าหน้าที่จังหวัดเท่านั้น");
  const lock = await writeLock(auth.session.role);
  if (lock) return lock;
  let body: unknown;
  try { body = await req.json(); } catch { return bad("ข้อมูลไม่ถูกต้อง"); }
  if (!isRecord(body) || typeof body.fy !== "number" || !Number.isInteger(body.fy) || !isRecord(body.rows)) return bad("ข้อมูลไม่ถูกต้อง");
  const { fy } = body, { from, to } = allowedYears();
  if (fy < from || fy > to) return bad(`นำเข้ายอดสรุปได้เฉพาะปีงบประมาณ ${from}–${to} (ปีที่เก่ากว่านี้เกินกรอบเก็บข้อมูล 5 ปี ปีปัจจุบันให้อำเภอรายงานรายเดือน)`);
  try {
    const settings = await readSettings(), fields = cfgOf(settings, fy).fertFields;
    const input = body.rows as Record<string, unknown>;
    const names = Object.keys(input);
    if (!names.length) return bad("ไม่มีข้อมูลให้บันทึก");
    const clean: Record<string, Record<string, number>> = {};
    for (const name of names) {
      if (!DISTRICTS.some(d => d.name === name)) return bad(`ไม่พบอำเภอ “${name}”`);
      const row = input[name];
      if (!isRecord(row)) return bad(`ข้อมูลของอำเภอ${name}ไม่ถูกต้อง`);
      const vals: Record<string, number> = {};
      for (const f of fields) {
        const v = row[f.key];
        if (v === undefined || v === null || v === "") { vals[f.key] = 0; continue; } // ช่องที่ไม่มีข้อมูลนับเป็น 0
        const n = parseAmount(v);
        if (n === null) return bad(`อำเภอ${name} · ${f.label}: ต้องเป็นตัวเลขที่ไม่ติดลบ`);
        vals[f.key] = n;
      }
      clean[name] = vals;
    }
    // กันยอดเบิ้ล: อำเภอที่มีรายงานรายเดือนของปีนี้อยู่แล้ว ห้ามมียอดสรุปรายปีซ้อน
    const monthlyRows = (await readAll()).filter(r => !isSummary(r) && r.status === "submitted" && fiscalYearOf(r.month) === fy);
    const clash = names.filter(n => monthlyRows.some(r => r.district === n));
    if (clash.length) return bad(`อำเภอ ${clash.join(", ")} มีรายงานรายเดือนของปีงบประมาณ ${fy} อยู่แล้ว นำเข้ายอดสรุปซ้อนไม่ได้ (จะนับซ้ำ) กรุณาเอาอำเภอเหล่านี้ออกจากไฟล์`, 409);
    const now = new Date().toISOString(), reporter = { name: `นำเข้ายอดสรุปรายปีโดย ${auth.session.username}`, position: "", phone: "" };
    for (const name of names) {
      await update(name, summaryMonth(fy), SUMMARY_ROUND, () => ({ district: name, month: summaryMonth(fy), round: SUMMARY_ROUND, values: clean[name], reporter, status: "submitted", updatedAt: now, submittedAt: now, late: false } as Report));
    }
    return NextResponse.json({ ok: true, fy, saved: names.length }, { headers: NO_STORE });
  } catch (e) {
    if (e instanceof ConflictError) return bad(e.message, 409);
    console.error("[history]", e); return bad("บันทึกไม่สำเร็จ กรุณาลองใหม่อีกครั้ง", 500);
  }
}

// DELETE { fy } : ลบยอดสรุปรายปีของปีงบประมาณนั้นทั้งหมด (เพื่อนำเข้าใหม่ หรือเปลี่ยนไปกรอกรายเดือนแทน)
export async function DELETE(req: NextRequest) {
  const auth = await requireSession(req);
  if ("res" in auth) return auth.res;
  if (auth.session.role !== "province") return forbidden("เฉพาะเจ้าหน้าที่จังหวัดเท่านั้น");
  const lock = await writeLock(auth.session.role);
  if (lock) return lock;
  let body: unknown;
  try { body = await req.json(); } catch { return bad("ข้อมูลไม่ถูกต้อง"); }
  if (!isRecord(body) || typeof body.fy !== "number" || !Number.isInteger(body.fy)) return bad("ข้อมูลไม่ถูกต้อง");
  try { return NextResponse.json({ ok: true, fy: body.fy, deleted: await deleteYearlySummaries(body.fy) }, { headers: NO_STORE }); }
  catch (e) { console.error("[history]", e); return bad("ลบไม่สำเร็จ กรุณาลองใหม่อีกครั้ง", 500); }
}
