import { NextResponse, type NextRequest } from "next/server";
import ExcelJS from "exceljs";
import { requireSession } from "@/lib/auth";
import { IMPORT_LIMITS, clampRows, type Rows } from "@/lib/import";

// อ่านไฟล์ Excel (.xlsx) ที่ผู้ใช้อัปโหลดเป็นตารางข้อความ ส่งกลับให้ฟอร์มจับคู่ช่องเอง · ไม่เขียนฐานข้อมูล
// ต้องล็อกอิน (อำเภอ/จังหวัด) · จำกัดขนาด/จำนวนแถว · ไม่ประมวลผลสูตรหรือแมโคร (อ่านเฉพาะค่าที่คำนวณไว้แล้ว)

const json = (error: string, status: number) => NextResponse.json({ error }, { status, headers: { "Cache-Control": "no-store" } });

function cellText(v: ExcelJS.CellValue): string {
  if (v === null || v === undefined) return "";
  if (typeof v === "number") return String(v);
  if (typeof v === "string") return v;
  if (typeof v === "boolean" || v instanceof Date) return "";
  if ("result" in v) return v.result === undefined || v.result === null || typeof v.result === "object" ? "" : String(v.result); // สูตร: ใช้ค่าที่คำนวณไว้
  if ("richText" in v) return v.richText.map(t => t.text).join("");
  if ("text" in v) return String(v.text ?? "");
  return "";
}

export async function POST(req: NextRequest) {
  const auth = await requireSession(req);
  if ("res" in auth) return auth.res;
  let file: FormDataEntryValue | null;
  try { file = (await req.formData()).get("file"); } catch { return json("อ่านไฟล์ที่อัปโหลดไม่ได้", 400); }
  if (!file || typeof file === "string") return json("ไม่พบไฟล์ที่อัปโหลด", 400);
  if (file.size > IMPORT_LIMITS.bytes) return json(`ไฟล์ใหญ่เกินไป (ไม่เกิน ${IMPORT_LIMITS.bytes / 1024 / 1024} MB)`, 413);
  const buf = Buffer.from(await file.arrayBuffer());
  if (buf.length < 4 || buf[0] !== 0x50 || buf[1] !== 0x4b) return json("รองรับเฉพาะไฟล์ .xlsx (ถ้าเป็น .xls เก่า ให้บันทึกเป็น .xlsx หรือ .csv ก่อน)", 400);
  try {
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(buf as unknown as ExcelJS.Buffer);
    for (const ws of wb.worksheets) {
      const rows: Rows = [];
      ws.eachRow({ includeEmpty: false }, (row, n) => {
        if (n > IMPORT_LIMITS.rows) return;
        const cells: string[] = [];
        for (let c = 1; c <= Math.min(row.cellCount, IMPORT_LIMITS.cols); c++) cells.push(cellText(row.getCell(c).value));
        if (cells.some(x => x.trim() !== "")) rows.push(cells);
      });
      if (rows.length) return NextResponse.json({ rows: clampRows(rows), sheet: ws.name }, { headers: { "Cache-Control": "no-store" } });
    }
    return json("ไฟล์ไม่มีข้อมูล", 400);
  } catch {
    return json("อ่านไฟล์ Excel ไม่ได้ ไฟล์อาจเสียหรือไม่ใช่ .xlsx", 400);
  }
}
