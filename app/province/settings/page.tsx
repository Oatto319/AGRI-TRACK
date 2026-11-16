"use client";
import { startTransition, useEffect, useState } from "react";
import { PageHead } from "@/components/Entry";
import YearSettings from "@/components/SettingsYear";
import ConfigSettings from "@/components/SettingsConfig";

// หน้าตั้งค่าเดียวของจังหวัด: ส่วนหลัก "ตั้งค่าประจำปี" (เลือกปีงบประมาณครั้งเดียว ตั้งรอบ/กำหนดส่ง/พื้นที่/เกษตรตำบลในหน้าเดียว)
// ส่วน "ขั้นสูง" = ปีงบประมาณ/ช่องข้อมูล/ชื่อหัวตาราง ใช้นาน ๆ ครั้ง
// ทั้งสองส่วนถูก mount ค้างไว้ตลอด (ซ่อนด้วย hidden) เพื่อไม่ให้ค่าที่แก้ค้างอยู่หายตอนสลับแท็บ
type Part = "year" | "config";
const PARTS: { key: Part; label: string; hint: string }[] = [
  { key: "year", label: "ตั้งค่าประจำปี", hint: "รอบ · กำหนดส่ง · พื้นที่ · เกษตรตำบล" },
  { key: "config", label: "ขั้นสูง", hint: "ปีงบประมาณ · ช่องข้อมูล · ชื่อหัวตาราง" },
];

export default function ProvinceSettingsPage() {
  const [part, setPart] = useState<Part>("year");
  // เปิดลิงก์ /province/settings#config (หรือลิงก์เดิม /province/config) แล้วไปที่ส่วนขั้นสูงเลย — อ่าน hash หลัง mount เท่านั้น
  useEffect(() => { startTransition(() => { if (window.location.hash === "#config") setPart("config"); }); }, []);
  const choose = (p: Part) => { setPart(p); window.history.replaceState(null, "", p === "config" ? "#config" : window.location.pathname); };

  return (
    <div>
      <PageHead title="ตั้งค่า" sub="เลือกปีงบประมาณ แก้เฉพาะช่องที่เปลี่ยน แล้วกดบันทึกครั้งเดียว · เฉพาะเจ้าหน้าที่จังหวัด · ไม่ต้องแก้โค้ด" />
      <div className="ux-seg" role="group" aria-label="เลือกส่วนการตั้งค่า">
        {PARTS.map(p => (
          <button key={p.key} type="button" aria-pressed={part === p.key} onClick={() => choose(p.key)}>
            {p.label}<small style={{ display: "block", fontWeight: 400, opacity: .75 }}>{p.hint}</small>
          </button>))}
      </div>
      <div hidden={part !== "year"}><YearSettings /></div>
      <div hidden={part !== "config"}><ConfigSettings /></div>
    </div>
  );
}
