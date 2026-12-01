import { describe, expect, it } from "vitest";
import { clampRows, matchDistricts, matchFields, parseCell, parseCsv, toCsv, IMPORT_LIMITS } from "@/lib/import";

const FIELDS = [
  { key: "manure", label: "ปุ๋ยคอก" },
  { key: "compost", label: "ปุ๋ยหมัก" },
  { key: "cowpea", label: "ปุ๋ยพืชสด (ถั่วพร้า)" },
];

describe("parseCell", () => {
  it("รับเลขธรรมดา คอมมา เลขไทย และช่องว่าง", () => {
    expect(parseCell("1,234.5")).toBe(1234.5);
    expect(parseCell(" ๑๒๓ ")).toBe(123);
    expect(parseCell("0")).toBe(0);
  });
  it("ไม่รับค่าอันตราย/ผิดรูปแบบ", () => {
    for (const bad of ["", "abc", "-5", "1e308", "0x10", "Infinity", "=1+1", "12 ตัน", "99999999999"]) expect(parseCell(bad)).toBeNull();
  });
});

describe("parseCsv / toCsv", () => {
  it("อ่านเครื่องหมายคำพูด BOM และตัวคั่นแท็บ/อัฒภาค", () => {
    expect(parseCsv('\uFEFFa,b\r\n"x,1","he said ""hi"""\r\n')).toEqual([["a", "b"], ["x,1", 'he said "hi"']]);
    expect(parseCsv("a\tb\n1\t2")).toEqual([["a", "b"], ["1", "2"]]);
    expect(parseCsv("a;b\n1;2")).toEqual([["a", "b"], ["1", "2"]]);
  });
  it("ข้ามบรรทัดว่าง", () => { expect(parseCsv("a,b\n\n,\n1,2\n")).toEqual([["a", "b"], ["1", "2"]]); });
  it("เขียนแล้วอ่านกลับได้ค่าเดิม และกัน formula injection", () => {
    const rows = [["รายการ", "ค่า"], ["=cmd()", "1,5"], ['q"t', "2"]];
    const text = toCsv(rows);
    expect(text.startsWith("\uFEFF")).toBe(true);
    expect(parseCsv(text)).toEqual([["รายการ", "ค่า"], ["'=cmd()", "1,5"], ['q"t', "2"]]);
  });
  it("จำกัดจำนวนแถว/คอลัมน์", () => {
    const big = Array.from({ length: IMPORT_LIMITS.rows + 50 }, () => Array.from({ length: IMPORT_LIMITS.cols + 5 }, () => "1"));
    const c = clampRows(big);
    expect(c).toHaveLength(IMPORT_LIMITS.rows); expect(c[0]).toHaveLength(IMPORT_LIMITS.cols);
  });
});

describe("matchFields", () => {
  it("แนวตั้ง: ชื่อช่อง | ตัวเลข | หน่วย", () => {
    const m = matchFields([["รายการ", "ปริมาณ", "หน่วย"], ["ปุ๋ยคอก", "1,200.5", "ตัน"], ["ปุ๋ยหมัก", "30", "ตัน"], ["ปุ๋ยพืชสด (ถั่วพร้า)", "", "ตัน"]], FIELDS);
    expect(m.values).toEqual({ manure: "1200.5", compost: "30" });
    expect(m.bad).toEqual([]); expect(m.unknown).toEqual([]);
  });
  it("แนวนอน: แถวหัว + แถวตัวเลข", () => {
    const m = matchFields([["หัวรายงาน"], ["ปุ๋ยคอก", "ปุ๋ยหมัก", "ปุ๋ยอื่น"], ["10", "20", "5"]], FIELDS);
    expect(m.values).toEqual({ manure: "10", compost: "20" });
    expect(m.unknown).toEqual(["ปุ๋ยอื่น"]);
  });
  it("จับด้วย key หรือชื่อที่มีหน่วยต่อท้าย ไม่สนช่องว่าง/วงเล็บ", () => {
    const m = matchFields([["manure", "7"], ["ปุ๋ย หมัก (ตัน)", "8"]], FIELDS);
    expect(m.values).toEqual({ manure: "7", compost: "8" });
  });
  it("ค่าที่ไม่ใช่ตัวเลข/ติดลบ ถูกข้ามและรายงานใน bad, ชื่อที่ไม่รู้จักใน unknown", () => {
    const m = matchFields([["ปุ๋ยคอก", "abc"], ["ปุ๋ยหมัก", "-3"], ["ปุ๋ยแปลก", "9"]], FIELDS);
    expect(m.values).toEqual({}); expect(m.bad.sort()).toEqual(["ปุ๋ยคอก", "ปุ๋ยหมัก"]); expect(m.unknown).toEqual(["ปุ๋ยแปลก"]);
  });
  it("ไฟล์ที่ไม่เกี่ยวข้องไม่ได้อะไรเลย", () => {
    expect(matchFields([["a", "b"], ["1", "2"]], FIELDS).values).toEqual({});
  });
});

describe("matchDistricts", () => {
  const D = ["เมืองศรีสะเกษ", "ขุนหาญ", "กันทรลักษ์"];
  const COLS = [
    { id: "areas", label: "พื้นที่ปลูกพืช", test: (h: string) => h.includes("พื้นที่") },
    { id: "tambons", label: "เกษตรตำบล", test: (h: string) => h.includes("ตำบล") },
  ];
  it("อ่านตามหัวคอลัมน์ แม้สลับลำดับ และชื่อมีหรือไม่มีคำว่า อำเภอ", () => {
    const m = matchDistricts([["อำเภอ", "เกษตรตำบล (ราย)", "พื้นที่ปลูกพืชทั้งหมด (ไร่)"], ["อำเภอขุนหาญ", "12", "34,500"], ["กันทรลักษ์", "15", ""]], D, COLS);
    expect(m.data.areas).toEqual({ ขุนหาญ: "34500" });
    expect(m.data.tambons).toEqual({ ขุนหาญ: "12", กันทรลักษ์: "15" });
    expect(m.districts).toBe(2);
  });
  it("ไม่มีหัวตาราง: ใช้ลำดับคอลัมน์ · ชื่อที่ไม่รู้จักถูกรายงาน · ค่าเสียถูกข้าม", () => {
    const m = matchDistricts([["ขุนหาญ", "100", "5"], ["อำเภอลับ", "1", "1"], ["กันทรลักษ์", "x", "7"]], D, COLS);
    expect(m.data.areas).toEqual({ ขุนหาญ: "100" });
    expect(m.data.tambons).toEqual({ ขุนหาญ: "5", กันทรลักษ์: "7" });
    expect(m.unknown).toEqual(["อำเภอลับ"]);
    expect(m.bad).toEqual(["กันทรลักษ์ · พื้นที่ปลูกพืช"]);
  });
});
