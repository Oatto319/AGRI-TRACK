"use client";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { useState } from "react";
import { DISTRICTS } from "@/lib/data";
import OrgLogo from "@/components/OrgLogo";

const ic = { width: 20, height: 20, viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: 2, strokeLinecap: "round", strokeLinejoin: "round", "aria-hidden": true } as const;

type Role = "district" | "province";
const ROLES: { key: Role; label: string }[] = [{ key: "district", label: "เจ้าหน้าที่อำเภอ" }, { key: "province", label: "เจ้าหน้าที่จังหวัด" }];

export default function Login() {
  const router = useRouter();
  const [role, setRole] = useState<Role>("district");
  const [district, setDistrict] = useState("");
  const [pass, setPass] = useState("");
  const [show, setShow] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const account = role === "province" ? "province" : district; // จังหวัดใช้บัญชี "province" · อำเภอใช้ชื่ออำเภอที่เลือก

  // แยกปุ่มอำเภอ/จังหวัด: สลับแล้วล้างรหัสผ่านและข้อความผิดพลาด กันกรอกรหัสผิดบัญชี
  function pick(r: Role) { if (r === role) return; setRole(r); setPass(""); setShow(false); setError(""); }
  function onTabKey(e: React.KeyboardEvent, i: number) {
    if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
    e.preventDefault();
    const next = ROLES[(i + (e.key === "ArrowRight" ? 1 : ROLES.length - 1)) % ROLES.length].key;
    pick(next); document.getElementById(`tab-${next}`)?.focus();
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!account || !pass) return setError(role === "district" ? "เลือกอำเภอและกรอกรหัสผ่านให้ครบ" : "กรอกรหัสผ่านให้ครบ");
    setBusy(true); setError("");
    try {
      const res = await fetch("/api/login", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ account, password: pass }) });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) return setError(data.error ?? `เข้าสู่ระบบไม่สำเร็จ (เซิร์ฟเวอร์ตอบ ${res.status} — ดู error ใน terminal)`);
      if (data.mustChange) return router.push("/change-password"); // บัญชีใหม่/ถูกรีเซ็ตรหัส ต้องตั้งรหัสผ่านเองก่อน
      router.push(data.role === "province" ? "/province" : "/district");
    } catch { setError("เชื่อมต่อเซิร์ฟเวอร์ไม่ได้ ลองใหม่อีกครั้ง"); }
    finally { setBusy(false); }
  }

  return (
    <div className="lgx">
      <section className="lgx-art">
        <div className="lgx-logo">
          <i><OrgLogo size={44} priority /></i>
          <div><b>สำนักงานเกษตรจังหวัดศรีสะเกษ</b><small>ระบบรายงานผลการดำเนินงานระดับอำเภอ (AGRI-TRACK)</small></div>
        </div>
      </section>

      <section className="lgx-form">
        <form className="lgx-card" onSubmit={submit} noValidate>
          <div className="lgx-tabs" role="tablist" aria-label="เลือกประเภทเจ้าหน้าที่">
            {ROLES.map((r, i) => (
              <button key={r.key} id={`tab-${r.key}`} type="button" role="tab" aria-selected={role === r.key} aria-controls="login-panel" tabIndex={role === r.key ? 0 : -1}
                className={role === r.key ? "on" : ""} onClick={() => pick(r.key)} onKeyDown={e => onTabKey(e, i)}>{r.label}</button>))}
          </div>
          <div id="login-panel" role="tabpanel" aria-labelledby={`tab-${role}`}>
          <h2>เข้าสู่ระบบ</h2>
          <p>{role === "district" ? "เลือกอำเภอและกรอกรหัสผ่าน" : "กรอกรหัสผ่านเจ้าหน้าที่จังหวัดศรีสะเกษ"}</p>
          {role === "district" && <div className="lgx-f"><label htmlFor="account">อำเภอ</label>
            <div className="lgx-in"><svg {...ic}><path d="M3 21h18M5 21V7l8-4v18M19 21V11l-6-4" /><path d="M9 9v.01M9 12v.01M9 15v.01M9 18v.01" /></svg>
              <select id="account" value={district} onChange={e => setDistrict(e.target.value)} autoComplete="organization" required>
                <option value="">เลือกอำเภอ</option>
                {DISTRICTS.map(d => <option key={d.name} value={d.name}>{d.name}</option>)}
              </select></div></div>}
          <div className="lgx-f"><label htmlFor="p">รหัสผ่าน</label>
            <div className="lgx-in"><svg {...ic}><rect x="4" y="11" width="16" height="10" rx="2" /><path d="M8 11V8a4 4 0 0 1 8 0v3" /></svg>
              <input id="p" type={show ? "text" : "password"} value={pass} onChange={e => setPass(e.target.value)} autoComplete="current-password" placeholder="กรอกรหัสผ่าน" />
              <button type="button" className="lgx-eye lgx-show" aria-label={show ? "ซ่อนรหัสผ่าน" : "แสดงรหัสผ่าน"} onClick={() => setShow(!show)}>{show ? "ซ่อน" : "แสดง"}</button></div></div>
          {error && <p className="lgx-err" role="alert">{error}</p>}
          <button className="ux-btn block" disabled={busy}>{busy ? "กำลังเข้าสู่ระบบ…" : "เข้าสู่ระบบ"}</button>
          <p className="lgx-help">{role === "district" ? "หากลืมรหัสผ่านหรือยังไม่มีบัญชี กรุณาติดต่อเจ้าหน้าที่จังหวัด" : "หากลืมรหัสผ่านเจ้าหน้าที่จังหวัด กรุณาติดต่อผู้ดูแลระบบ"}</p>
          <p className="lgx-help"><Link href="/public">ดูสรุปผลการดำเนินงานสำหรับประชาชน (ไม่ต้องเข้าสู่ระบบ)</Link></p>
          </div>
        </form>
      </section>
    </div>
  );
}
