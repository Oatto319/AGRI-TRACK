/**
 * ตัวช่วยนำเข้าข้อมูลจากไฟล์ Excel/CSV ไปกรอกลงฟอร์ม (ฟังก์ชันล้วน ไม่แตะเครือข่าย/ฐานข้อมูล จึงทดสอบง่าย)
 * - แปลงไฟล์เป็นตาราง string[][] (CSV ที่ฝั่งเบราว์เซอร์ · xlsx ที่ /api/import/parse)
 * - จับคู่ "ชื่อช่อง" หรือ "ชื่ออำเภอ" กับค่าตัวเลข แล้วคืนผลให้ฟอร์มตรวจ/ยืนยันก่อนบันทึกเสมอ (ไม่บันทึกเอง)
 */
import { MAX_AMOUNT } from "./data/validate";

export type Rows = string[][];

/** จำกัดขนาดตารางที่รับเข้า กันไฟล์ใหญ่ผิดปกติ */
export const IMPORT_LIMITS = { bytes: 2 * 1024 * 1024, rows: 1000, cols: 60 } as const;

const THAI_DIGITS = "๐๑๒๓๔๕๖๗๘๙";

/** ตัดเว้นวรรค เครื่องหมาย และวงเล็บ เหลือเฉพาะตัวอักษร/ตัวเลข (รักษาสระและวรรณยุกต์ไทย) เพื่อเทียบชื่อ */
export const norm = (s: string) => s.normalize("NFC").toLowerCase().replace(/[^\p{L}\p{N}\p{M}]/gu, "");

/** แปลงข้อความในเซลล์เป็นตัวเลขที่ปลอดภัย: รับ "1,234.5", เลขไทย, ช่องว่าง · ไม่รับสูตร/เลขฐาน/ค่าติดลบ/เกิน MAX_AMOUNT · ไม่ผ่านคืน null */
export function parseCell(raw: string): number | null {
  const t = raw.trim().replace(/[๐-๙]/g, c => String(THAI_DIGITS.indexOf(c))).replace(/[,\s\u00a0]/g, "");
  if (!/^\d+(\.\d+)?$/.test(t)) return null;
  const n = Number(t);
  return Number.isFinite(n) && n <= MAX_AMOUNT ? n : null;
}
const isBlank = (s: string | undefined) => s === undefined || s.trim() === "";
const looksNumeric = (s: string | undefined) => !isBlank(s) && /^[-+]?[\d๐-๙][\d๐-๙,.\s]*$/.test(s!.trim());

// ---------- CSV ----------
/** อ่าน CSV/TSV (ตัดตัวคั่นเองจากบรรทัดแรก: , ; แท็บ) รองรับเครื่องหมายคำพูดและ BOM */
export function parseCsv(text: string): Rows {
  const src = text.replace(/^\uFEFF/, "");
  const first = src.split(/\r?\n/, 1)[0] ?? "";
  const count = (c: string) => first.split(c).length - 1;
  const delim = [",", "\t", ";"].map(c => ({ c, n: count(c) })).sort((a, b) => b.n - a.n)[0];
  const d = delim.n > 0 ? delim.c : ",";
  const rows: Rows = [];
  let row: string[] = [], cell = "", q = false;
  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (q) {
      if (ch === '"') { if (src[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += ch;
    } else if (ch === '"') q = true;
    else if (ch === d) { row.push(cell); cell = ""; }
    else if (ch === "\n" || ch === "\r") { if (ch === "\r" && src[i + 1] === "\n") i++; row.push(cell); rows.push(row); row = []; cell = ""; }
    else cell += ch;
  }
  if (cell !== "" || row.length) { row.push(cell); rows.push(row); }
  return clampRows(rows.filter(r => r.some(c => c.trim() !== "")));
}

/** ตัดตารางให้อยู่ในขีดจำกัด · คืนตารางใหม่ (ไม่แก้ของเดิม) */
export const clampRows = (rows: Rows): Rows => rows.slice(0, IMPORT_LIMITS.rows).map(r => r.slice(0, IMPORT_LIMITS.cols).map(c => String(c ?? "")));

/** สร้างไฟล์ CSV (UTF-8 มี BOM เพื่อให้ Excel เปิดภาษาไทยไม่เพี้ยน) · ป้องกัน CSV/formula injection ด้วยการนำหน้าเซลล์ที่ขึ้นต้นด้วย = + - @ */
export function toCsv(rows: Rows): string {
  const esc = (c: string) => { const s = /^[=+@]/.test(c) ? `'${c}` : c; return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
  return "\uFEFF" + rows.map(r => r.map(esc).join(",")).join("\r\n") + "\r\n";
}

// ---------- จับคู่ "ชื่อช่อง" → ค่า (ฟอร์มรายงานของอำเภอ) ----------
export interface FieldMatch {
  /** key ช่อง → ข้อความตัวเลข (พร้อมใส่ลงฟอร์ม) */
  values: Record<string, string>;
  /** ชื่อในไฟล์ที่ไม่ตรงกับช่องใดของฟอร์ม (มีตัวเลขแต่หาช่องไม่เจอ) */
  unknown: string[];
  /** ช่องที่พบแต่ค่าไม่ใช่ตัวเลขที่ใช้ได้ */
  bad: string[];
}

/**
 * รองรับ 2 รูปแบบตาราง:
 * - แนวตั้ง: คอลัมน์แรก = ชื่อช่อง, คอลัมน์ถัดไป = ตัวเลข (รูปแบบของไฟล์ตัวอย่าง)
 * - แนวนอน: แถวหัว = ชื่อช่อง, แถวถัดไป = ตัวเลข (ตารางแถวเดียว)
 * จับชื่อช่องจากข้อความ label หรือ key (เทียบแบบไม่สนช่องว่าง/วงเล็บ) · ชื่อที่มีหน่วยต่อท้าย เช่น "ปุ๋ยคอก (ตัน)" ก็จับได้ถ้าไม่กำกวม
 */
export function matchFields(rows: Rows, fields: { key: string; label: string }[]): FieldMatch {
  const byNorm = new Map<string, string>();
  for (const f of fields) { byNorm.set(norm(f.label), f.key); byNorm.set(norm(f.key), f.key); }
  const find = (cell: string): string | undefined => {
    const n = norm(cell);
    if (!n) return undefined;
    const exact = byNorm.get(n);
    if (exact) return exact;
    const hits = fields.filter(f => { const l = norm(f.label); return l.length >= 3 && n.startsWith(l); });
    return hits.length === 1 ? hits[0].key : undefined;
  };
  const out: FieldMatch = { values: {}, unknown: [], bad: [] };
  const labelOf = (k: string) => fields.find(f => f.key === k)?.label ?? k;
  const put = (key: string, raw: string | undefined) => {
    if (key in out.values || isBlank(raw)) return;
    const n = parseCell(raw!);
    if (n === null) { if (!out.bad.includes(labelOf(key))) out.bad.push(labelOf(key)); return; }
    out.values[key] = String(n);
  };

  const hits: { r: number; c: number; key: string }[] = [];
  rows.forEach((row, r) => row.forEach((cell, c) => { const k = find(cell); if (k) hits.push({ r, c, key: k }); }));
  const rowsWithHits = new Set(hits.map(h => h.r));
  const horizontal = hits.length >= 2 && rowsWithHits.size === 1;

  if (horizontal) {
    const hr = hits[0].r;
    const data = rows.slice(hr + 1).find(r => r.some(c => !isBlank(c)));
    for (const h of hits) put(h.key, data?.[h.c]);
    rows[hr].forEach((cell, c) => { if (!isBlank(cell) && !find(cell) && looksNumeric(data?.[c])) out.unknown.push(cell.trim()); });
  } else {
    for (const h of hits) {
      const after = rows[h.r].slice(h.c + 1);
      // ค่า = เซลล์ตัวเลขแรกทางขวา · ถ้าไม่มี แต่ช่องถัดไปมีข้อความ (เช่น "abc") ให้รายงานว่าเป็นค่าเสีย · ช่องค่าว่าง (เหลือแต่หน่วย) ถือว่าไม่ได้กรอก
      const val = after.find(looksNumeric) ?? (isBlank(after[0]) ? undefined : after[0]);
      put(h.key, val ?? (hits.length === 1 ? rows[h.r + 1]?.[h.c] : undefined)); // จับได้ช่องเดียวทั้งไฟล์: ค่าอาจอยู่ใต้ชื่อ
    }
    for (const row of rows) {
      const name = row[0];
      if (isBlank(name) || find(name)) continue;
      if (looksNumeric(row[1]) && !looksNumeric(name)) out.unknown.push(name.trim());
    }
  }
  out.unknown = [...new Set(out.unknown)];
  return out;
}

// ---------- จับคู่ "ชื่ออำเภอ" → ค่าหลายคอลัมน์ (ตารางจังหวัด) ----------
export interface DistrictColumn { id: string; /** ชื่อที่แสดงในข้อความเตือน */ label: string; /** true เมื่อหัวคอลัมน์นี้คือคอลัมน์ที่ต้องการ */ test: (headerNorm: string) => boolean }
export interface DistrictMatch {
  /** id คอลัมน์ → { ชื่ออำเภอ → ข้อความตัวเลข } */
  data: Record<string, Record<string, string>>;
  /** ชื่อในไฟล์ที่ไม่ตรงกับอำเภอใดในระบบ */
  unknown: string[];
  /** "อำเภอ · คอลัมน์" ที่ค่าไม่ใช่ตัวเลขที่ใช้ได้ */
  bad: string[];
  /** จำนวนอำเภอที่พบในไฟล์ */
  districts: number;
}

const stripPrefix = (s: string) => norm(s).replace(/^(อำเภอ|อ)(?=.)/u, "");

/**
 * ตารางที่แต่ละแถวคืออำเภอ: หาแถวหัวตารางจากคำของคอลัมน์ แล้วอ่านแถวข้อมูลที่ขึ้นต้นด้วยชื่ออำเภอ (มีหรือไม่มีคำว่า "อำเภอ"/"อ." ก็ได้)
 * ถ้าไม่พบหัวตาราง ใช้ตัวเลขตามลำดับคอลัมน์ที่กำหนด
 */
export function matchDistricts(rows: Rows, districts: string[], columns: DistrictColumn[]): DistrictMatch {
  const byName = new Map(districts.map(d => [stripPrefix(d), d]));
  const colIdx: Record<string, number> = {};
  for (const row of rows) {
    const found: Record<string, number> = {};
    row.forEach((cell, c) => { const n = norm(cell); if (!n) return; for (const col of columns) if (!(col.id in found) && col.test(n)) { found[col.id] = c; break; } });
    if (Object.keys(found).length > Object.keys(colIdx).length) Object.assign(colIdx, found);
    if (Object.keys(colIdx).length === columns.length) break;
  }
  const out: DistrictMatch = { data: Object.fromEntries(columns.map(c => [c.id, {}])), unknown: [], bad: [], districts: 0 };
  const seen = new Set<string>();
  for (const row of rows) {
    const nameCol = row.findIndex(c => byName.has(stripPrefix(c)));
    if (nameCol < 0) {
      const first = row[0];
      if (!isBlank(first) && !looksNumeric(first) && row.slice(1).some(looksNumeric) && !columns.some(c => c.test(norm(first)))) out.unknown.push(first.trim());
      continue;
    }
    const name = byName.get(stripPrefix(row[nameCol]))!;
    if (seen.has(name)) continue;
    seen.add(name);
    const after = row.slice(nameCol + 1);
    columns.forEach((col, i) => {
      const raw = col.id in colIdx ? row[colIdx[col.id]] : after[i];
      if (isBlank(raw)) return;
      const n = parseCell(raw!);
      if (n === null) { out.bad.push(`${name} · ${col.label}`); return; }
      out.data[col.id][name] = String(n);
    });
  }
  out.districts = seen.size;
  out.unknown = [...new Set(out.unknown)];
  return out;
}

// ---------- ข้อความสรุปผลนำเข้า (แสดงใต้ปุ่ม) ----------
const list = (xs: string[], n = 4) => xs.slice(0, n).join(", ") + (xs.length > n ? ` และอีก ${xs.length - n} รายการ` : "");

export function describeFieldImport(m: FieldMatch, total: number): string {
  const n = Object.keys(m.values).length, lines = [`นำเข้า ${n} จาก ${total} ช่องแล้ว · ตรวจตัวเลขให้ถูกต้องก่อนกดส่ง (ระบบยังไม่ได้ส่งรายงาน)`];
  if (n < total) lines.push(`ช่องที่ไม่มีข้อมูลในไฟล์: ${total - n} ช่อง (ไม่ถูกเปลี่ยนแปลง)`);
  if (m.bad.length) lines.push(`ข้ามเพราะค่าไม่ใช่ตัวเลข: ${list(m.bad)}`);
  if (m.unknown.length) lines.push(`ไม่ตรงกับช่องในแบบฟอร์ม จึงไม่ได้นำเข้า: ${list(m.unknown)}`);
  return lines.join("\n");
}

export function describeDistrictImport(m: DistrictMatch, total: number, applied: number): string {
  const lines = [`นำเข้าข้อมูล ${m.districts} จาก ${total} อำเภอ (${applied} ช่องตัวเลข) · ตรวจแล้วกด “บันทึกการตั้งค่า” ด้านล่างเพื่อยืนยัน`];
  if (m.bad.length) lines.push(`ข้ามเพราะค่าไม่ใช่ตัวเลข: ${list(m.bad)}`);
  if (m.unknown.length) lines.push(`ชื่อที่ไม่ตรงกับอำเภอในระบบ จึงไม่ได้นำเข้า: ${list(m.unknown)}`);
  return lines.join("\n");
}
