import Image from "next/image";

// ตราสัญลักษณ์กรมส่งเสริมการเกษตร · ไฟล์ต้นฉบับ public/logo-doae.png (พื้นหลังโปร่งใส)
// ใช้คอมโพเนนต์นี้ที่เดียว เมื่อเปลี่ยนโลโก้ให้แทนที่ไฟล์ในโฟลเดอร์ public/ และ assets/ (PDF)
export default function OrgLogo({ size = 40, priority = false }: { size?: number; priority?: boolean }) {
  return <Image src="/logo-doae.png" alt="ตรากรมส่งเสริมการเกษตร" width={size} height={size} priority={priority} className="org-logo" />;
}
