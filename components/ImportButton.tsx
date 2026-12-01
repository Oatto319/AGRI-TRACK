"use client";
import { useRef, useState } from "react";
import { IMPORT_LIMITS, clampRows, parseCsv, toCsv, type Rows } from "@/lib/import";

export interface ImportResult { ok: boolean; text: string }

/**
 * ปุ่มนำเข้าตัวเลขจากไฟล์ Excel (.xlsx) หรือ CSV ไปกรอกลงฟอร์ม + ปุ่มดาวน์โหลดไฟล์ตัวอย่าง (ใส่ค่าปัจจุบันให้แก้ต่อได้)
 * ปุ่มนี้แค่อ่านไฟล์เป็นตาราง ส่งให้ฟอร์ม (onRows) จับคู่ช่อง · ฟอร์มต้องไม่บันทึก/ส่งเอง ให้ผู้ใช้ตรวจแล้วกดเองเสมอ
 */
export default function ImportButton({ templateName, template, onRows, disabled, hint }: {
  templateName: string;
  template: () => Rows;
  onRows: (rows: Rows) => Promise<ImportResult> | ImportResult;
  disabled?: boolean;
  hint?: string;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [res, setRes] = useState<ImportResult | null>(null);

  async function readFile(file: File): Promise<Rows> {
    if (file.size > IMPORT_LIMITS.bytes) throw new Error(`ไฟล์ใหญ่เกินไป (ไม่เกิน ${IMPORT_LIMITS.bytes / 1024 / 1024} MB)`);
    if (/\.xlsx$/i.test(file.name)) {
      const body = new FormData(); body.append("file", file);
      const r = await fetch("/api/import/parse", { method: "POST", body });
      const data: unknown = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(typeof data === "object" && data !== null && "error" in data && typeof data.error === "string" ? data.error : "อ่านไฟล์ไม่สำเร็จ");
      return (data as { rows: Rows }).rows;
    }
    if (/\.(csv|tsv|txt)$/i.test(file.name)) return clampRows(parseCsv(await file.text()));
    throw new Error("รองรับไฟล์ .xlsx หรือ .csv เท่านั้น (ถ้าเป็น .xls เก่า ให้บันทึกเป็น .xlsx ก่อน)");
  }

  async function pick(file: File | undefined) {
    if (!file) return;
    setBusy(true); setRes(null);
    try { setRes(await onRows(await readFile(file))); }
    catch (e) { setRes({ ok: false, text: e instanceof Error ? e.message : "นำเข้าไม่สำเร็จ" }); }
    finally { setBusy(false); if (input.current) input.current.value = ""; }
  }

  function download() {
    const url = URL.createObjectURL(new Blob([toCsv(template())], { type: "text/csv;charset=utf-8" }));
    const a = document.createElement("a"); a.href = url; a.download = `${templateName}.csv`; a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  return (
    <div className="imp">
      <div className="imp-row">
        <button type="button" className="ux-btn line sm" disabled={disabled || busy} onClick={() => input.current?.click()}>
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M12 3v12" /><path d="M7 10l5 5 5-5" /><path d="M5 21h14" /></svg>
          {busy ? "กำลังอ่านไฟล์…" : "นำเข้าจาก Excel / CSV"}
        </button>
        <button type="button" className="imp-link" onClick={download}>ดาวน์โหลดไฟล์ตัวอย่าง</button>
        <input ref={input} type="file" hidden accept=".xlsx,.csv,.tsv,.txt,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" onChange={e => void pick(e.target.files?.[0])} />
      </div>
      {hint && <p className="ux-hint">{hint}</p>}
      {res && <p className={`imp-msg${res.ok ? "" : " bad"}`} role="status">{res.text}</p>}
    </div>
  );
}
