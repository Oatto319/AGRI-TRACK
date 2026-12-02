"use client";
import { useCallback, useEffect, useMemo, useState } from "react";
import { DISTRICTS, cfgOf } from "@/lib/data";
import { PageHead } from "@/components/Entry";
import { useProvince } from "@/components/Province";
import { useConfirm } from "@/components/ConfirmDialog";
import ImportButton, { type ImportResult } from "@/components/ImportButton";
import Skeleton from "@/components/Skeleton";
import { describeDistrictImport, matchDistricts, norm, parseCell, type Rows } from "@/lib/import";
import { fmtExact } from "@/lib/summary";

interface Info { currentFy: number; fromFy: number; toFy: number; summaries: Record<string, Record<string, Record<string, number>>>; monthly: Record<string, string[]> }
type Grid = Record<string, Record<string, string>>; // อำเภอ → คีย์ช่อง → ข้อความตัวเลข
const errOf = (d: unknown, fb: string) => (typeof d === "object" && d !== null && "error" in d && typeof (d as { error: unknown }).error === "string" ? (d as { error: string }).error : fb);
const numOf = (s: string | undefined) => { const n = s === undefined || s === "" ? 0 : Number(s); return Number.isFinite(n) ? n : 0; };

// หน้า "ข้อมูลย้อนหลัง" ของจังหวัด: กรอก/นำเข้ายอดปุ๋ยอินทรีย์ "รวมทั้งปี" ของปีงบประมาณที่ผ่านมา (กรณีไม่มีข้อมูลรายเดือน)
// ยอดนี้นับในยอดรวม/เทียบ 3 ปี/PDF ของปีนั้น แต่ไม่มีกราฟหรือคอลัมน์รายเดือน
export default function FertHistory() {
  const confirm = useConfirm();
  const { settings, reloadReports } = useProvince();
  const [info, setInfo] = useState<Info | null>(null);
  const [err, setErr] = useState("");
  const [fyIn, setFyIn] = useState<number | null>(null);
  const [grid, setGrid] = useState<Grid>({});
  const [gridFy, setGridFy] = useState(0);
  const [dirty, setDirty] = useState(false);
  const [msg, setMsg] = useState<{ t: string; bad?: boolean } | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const r = await fetch("/api/history"), d: unknown = await r.json();
      if (!r.ok) throw new Error(errOf(d, "โหลดข้อมูลไม่สำเร็จ"));
      setInfo(d as Info);
    } catch (e) { setErr(e instanceof Error ? e.message : "โหลดข้อมูลไม่สำเร็จ"); }
  }, []);
  useEffect(() => { void load(); }, [load]); // eslint-disable-line react-hooks/set-state-in-effect -- โหลดข้อมูลตอนเปิดหน้า

  const years = useMemo(() => info ? Array.from({ length: Math.max(0, info.toFy - info.fromFy + 1) }, (_, i) => info.toFy - i) : [], [info]);
  const fy = fyIn ?? years[0] ?? 0;
  const fields = useMemo(() => cfgOf(settings, fy || undefined).fertFields, [settings, fy]);
  const locked = useMemo(() => new Set(info?.monthly[String(fy)] ?? []), [info, fy]); // อำเภอที่มีรายงานรายเดือนของปีนี้แล้ว
  const saved = info?.summaries[String(fy)] ?? {};
  const hasSaved = Object.keys(saved).length > 0;

  // ซิงก์ตารางกับข้อมูลที่บันทึกไว้เมื่อเปลี่ยนปี/โหลดเสร็จ (เฉพาะตอนที่ยังไม่ได้แก้)
  if (info && fy && (gridFy !== fy || (!dirty && Object.keys(grid).length === 0))) {
    setGrid(Object.fromEntries(DISTRICTS.map(d => [d.name, Object.fromEntries(fields.map(f => { const v = info.summaries[String(fy)]?.[d.name]?.[f.key]; return [f.key, v === undefined ? "" : String(v)]; }))])));
    setGridFy(fy); setDirty(false);
  }
  useEffect(() => {
    if (!dirty) return;
    const h = (e: BeforeUnloadEvent) => { e.preventDefault(); };
    window.addEventListener("beforeunload", h); return () => window.removeEventListener("beforeunload", h);
  }, [dirty]);

  async function changeFy(y: number) {
    if (dirty && !(await confirm({ title: "เปลี่ยนปีงบประมาณ", message: "มีตัวเลขที่ยังไม่บันทึก ถ้าเปลี่ยนปีจะหายไป\nต้องการเปลี่ยนปีใช่หรือไม่?", confirmLabel: "เปลี่ยนปี" }))) return;
    setMsg(null); setFyIn(y); setGrid({}); setDirty(false);
  }
  const setCell = (d: string, k: string, v: string) => { if (v !== "" && !/^\d*\.?\d{0,6}$/.test(v)) return; setGrid(g => ({ ...g, [d]: { ...g[d], [k]: v } })); setDirty(true); setMsg(null); };

  const filled = (d: string) => !locked.has(d) && fields.some(f => (grid[d]?.[f.key] ?? "") !== "");
  const colSum = (k: string) => DISTRICTS.reduce((a, d) => a + numOf(grid[d.name]?.[k]), 0);
  const rowSum = (d: string) => fields.reduce((a, f) => a + numOf(grid[d]?.[f.key]), 0);
  const grand = fields.reduce((a, f) => a + colSum(f.key), 0);

  function importRows(rows: Rows): ImportResult {
    const m = matchDistricts(rows, DISTRICTS.map(d => d.name), fields.map(f => ({ id: f.key, label: f.label, test: (h: string) => h === norm(f.label) || h === norm(f.label) + "ตัน" })));
    let n = 0; const skipped: string[] = [];
    const next: Grid = JSON.parse(JSON.stringify(grid));
    for (const f of fields) for (const [d, v] of Object.entries(m.data[f.key] ?? {})) {
      if (locked.has(d)) { if (!skipped.includes(d)) skipped.push(d); continue; }
      next[d][f.key] = v; n++;
    }
    if (!n) return { ok: false, text: "ไม่พบตัวเลขที่ตรงกับตาราง · คอลัมน์แรกต้องเป็นชื่ออำเภอ และหัวคอลัมน์ต้องตรงกับชื่อช่องปุ๋ยด้านล่าง ลองดาวน์โหลดไฟล์ตัวอย่างไปกรอกต่อ" };
    setGrid(next); setDirty(true); setMsg(null);
    return { ok: true, text: describeDistrictImport(m, DISTRICTS.length, n).replace("“บันทึกการตั้งค่า” ด้านล่าง", "“บันทึกยอดสรุป” ด้านล่าง") + (skipped.length ? `\nข้ามอำเภอที่มีรายงานรายเดือนของปีนี้แล้ว: ${skipped.join(", ")}` : "") };
  }

  async function save() {
    const rows: Grid = {};
    for (const d of DISTRICTS) if (filled(d.name)) {
      for (const f of fields) { const v = grid[d.name][f.key]; if (v !== "" && parseCell(v) === null) { setMsg({ t: `อำเภอ${d.name} · ${f.label}: ตัวเลขไม่ถูกต้อง`, bad: true }); return; } }
      rows[d.name] = grid[d.name];
    }
    if (!Object.keys(rows).length) { setMsg({ t: "ยังไม่มีตัวเลขให้บันทึก", bad: true }); return; }
    const empty = DISTRICTS.filter(d => !locked.has(d.name) && !rows[d.name]).length;
    if (!(await confirm({ title: `บันทึกยอดสรุปปีงบประมาณ ${fy}`, message: `บันทึกยอด ${Object.keys(rows).length} อำเภอ รวม ${fmtExact(Object.keys(rows).reduce((a, d) => a + rowSum(d), 0))} ตัน${empty ? `\nอีก ${empty} อำเภอยังไม่มีตัวเลข จะไม่ถูกบันทึก (นับเป็น 0 ในยอดปีนี้)` : ""}\n\nช่องที่เว้นว่างของอำเภอที่บันทึกจะนับเป็น 0`, confirmLabel: "บันทึก" }))) return;
    setBusy(true); setMsg(null);
    try {
      const r = await fetch("/api/history", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ fy, rows }) }), d: unknown = await r.json();
      if (!r.ok) throw new Error(errOf(d, "บันทึกไม่สำเร็จ"));
      setDirty(false); setGrid({}); await load(); reloadReports();
      setMsg({ t: `บันทึกยอดสรุปปีงบประมาณ ${fy} แล้ว (${Object.keys(rows).length} อำเภอ)` });
    } catch (e) { setMsg({ t: e instanceof Error ? e.message : "บันทึกไม่สำเร็จ", bad: true }); } finally { setBusy(false); }
  }

  async function remove() {
    if (!(await confirm({ title: `ลบยอดสรุปปีงบประมาณ ${fy}`, message: "ลบยอดสรุปรายปีที่บันทึกไว้ของปีนี้ทั้งหมด (ไม่กระทบรายงานรายเดือน)\nยอดรวมและการเทียบ 3 ปีของปีนี้จะกลับเป็น 0 จนกว่าจะนำเข้าใหม่", confirmLabel: "ลบยอดสรุป", danger: true }))) return;
    setBusy(true); setMsg(null);
    try {
      const r = await fetch("/api/history", { method: "DELETE", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ fy }) }), d: unknown = await r.json();
      if (!r.ok) throw new Error(errOf(d, "ลบไม่สำเร็จ"));
      setDirty(false); setGrid({}); await load(); reloadReports(); setMsg({ t: `ลบยอดสรุปปีงบประมาณ ${fy} แล้ว` });
    } catch (e) { setMsg({ t: e instanceof Error ? e.message : "ลบไม่สำเร็จ", bad: true }); } finally { setBusy(false); }
  }

  return (
    <div>
      <PageHead title="ข้อมูลปุ๋ยย้อนหลัง (ยอดรวมทั้งปี)" sub="สำหรับปีที่มีแต่ยอดสรุปรวมทั้งปี ไม่มีข้อมูลรายเดือน · ยอดนี้ถูกนับในยอดรวม เทียบ 3 ปี และรายงาน PDF ของปีนั้น" />
      {err && <p className="ux-toast bad" role="alert">{err}</p>}
      {!info && !err && <Skeleton variant="card" />}
      {info && years.length === 0 && <p className="ux-empty">ยังไม่มีปีงบประมาณย้อนหลังที่นำเข้าได้</p>}
      {info && years.length > 0 && fy > 0 && <>
        <section className="ux-card">
          <h2>เลือกปีงบประมาณ</h2>
          <label className="ux-select-l">ปีงบประมาณ
            <select className="ux-select" value={fy} onChange={e => { void changeFy(Number(e.target.value)); }} aria-label="ปีงบประมาณ">
              {years.map(y => <option key={y} value={y}>{y}{info.summaries[String(y)] ? " · มียอดสรุปแล้ว" : ""}</option>)}
            </select>
          </label>
          <p className="ux-note">• นำเข้าได้เฉพาะปีงบประมาณ {info.fromFy}–{info.toFy} (ย้อนหลังตามกรอบเก็บข้อมูล 5 ปี · ปีปัจจุบัน {info.currentFy} ให้อำเภอรายงานรายเดือน)</p>
          <p className="ux-note">• ปีที่มียอดสรุป จะแสดงเป็นยอดทั้งปีเสมอ (ไม่มีกราฟ/คอลัมน์รายเดือน และไม่นับเป็นการส่งรายงาน) · อำเภอที่มีรายงานรายเดือนของปีนั้นแล้วจะนำเข้าซ้อนไม่ได้ เพื่อไม่ให้ยอดนับซ้ำ</p>
        </section>
        <section className="ux-card">
          <h2>ยอดปุ๋ยอินทรีย์ปีงบประมาณ {fy} (หน่วย: ตัน)</h2>
          <ImportButton templateName={`ยอดปุ๋ยย้อนหลัง-ปีงบประมาณ-${fy}`} onRows={importRows}
            template={() => [["อำเภอ", ...fields.map(f => f.label)], ...DISTRICTS.map(d => [d.name, ...fields.map(f => grid[d.name]?.[f.key] ?? "")])]}
            hint="ไฟล์ตัวอย่างมีชื่ออำเภอและชื่อช่องปุ๋ยให้แล้ว กรอกตัวเลขใน Excel แล้วนำเข้า · ช่องที่ไม่มีข้อมูลเว้นว่างได้" />
          <div className="ux-tw" style={{ overflowX: "auto" }}>
            <table className="ux-table">
              <thead><tr><th className="sticky">อำเภอ</th>{fields.map(f => <th key={f.key}>{f.label}</th>)}<th>รวม</th></tr></thead>
              <tbody>
                {DISTRICTS.map(d => (
                  <tr key={d.name}>
                    <td className="sticky">{d.name}{locked.has(d.name) && <small style={{ display: "block", color: "var(--muted)" }}>มีรายงานรายเดือนแล้ว</small>}</td>
                    {fields.map(f => <td key={f.key}><input inputMode="decimal" className="hist-in" disabled={locked.has(d.name) || busy} value={grid[d.name]?.[f.key] ?? ""} onChange={e => setCell(d.name, f.key, e.target.value)} aria-label={`${d.name} ${f.label} (ตัน)`} /></td>)}
                    <td><b>{fmtExact(rowSum(d.name))}</b></td>
                  </tr>))}
              </tbody>
              <tfoot><tr><td className="sticky">รวมทั้งจังหวัด</td>{fields.map(f => <td key={f.key}><b>{fmtExact(colSum(f.key))}</b></td>)}<td><b>{fmtExact(grand)}</b></td></tr></tfoot>
            </table>
          </div>
          <div className="imp-row" style={{ marginTop: "1rem" }}>
            <button type="button" className="ux-btn" disabled={busy || !dirty} onClick={() => { void save(); }}>{busy ? "กำลังบันทึก…" : `บันทึกยอดสรุปปี ${fy}`}</button>
            {hasSaved && <button type="button" className="ux-btn line" disabled={busy} onClick={() => { void remove(); }}>ลบยอดสรุปปี {fy}</button>}
            {dirty && <span className="ux-hint">มีตัวเลขที่ยังไม่บันทึก</span>}
          </div>
          {msg && <p className={`imp-msg${msg.bad ? " bad" : ""}`} role={msg.bad ? "alert" : "status"}>{msg.t}</p>}
        </section>
      </>}
    </div>
  );
}
