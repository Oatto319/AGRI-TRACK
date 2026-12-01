import Link from "next/link";
import OrgLogo from "@/components/OrgLogo";

export const metadata = { title: "ไม่พบหน้านี้" };

export default function NotFound() {
  return (
    <main style={{ minHeight: "100vh", display: "grid", placeItems: "center", padding: "2rem", textAlign: "center" }}>
      <div>
        <div style={{ width: 88, height: 88, margin: "0 auto 1rem" }}><OrgLogo size={88} /></div>
        <h1>ไม่พบหน้าที่ต้องการ</h1>
        <p style={{ color: "var(--muted)", margin: ".5rem 0 1.2rem" }}>ลิงก์อาจไม่ถูกต้องหรือหน้านี้ถูกย้ายแล้ว</p>
        <Link className="ux-btn" href="/">กลับหน้าแรก</Link>
      </div>
    </main>
  );
}
