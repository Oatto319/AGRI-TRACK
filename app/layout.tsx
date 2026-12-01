import type { Metadata, Viewport } from "next";
import localFont from "next/font/local";
import "./globals.css";
import "./ux.css";
import "./gov.css";
import { ConfirmProvider } from "@/components/ConfirmDialog";

// ฟอนต์ฝังในโปรเจค (assets/fonts) ไม่พึ่ง Google Fonts: build ได้แม้ออฟไลน์ และผู้ใช้ไม่ส่งข้อมูลไปเซิร์ฟเวอร์ภายนอก
const body = localFont({
  src: [
    { path: "../assets/fonts/Sarabun-Regular.ttf", weight: "400", style: "normal" },
    { path: "../assets/fonts/Sarabun-Bold.ttf", weight: "700", style: "normal" },
  ],
  variable: "--f-body",
  display: "swap",
});
export const metadata: Metadata = {
  title: { default: "ระบบรายงานผลการดำเนินงานระดับอำเภอ", template: "%s · AGRI-TRACK" },
  description: "ระบบรายงานผลการดำเนินงานระดับอำเภอ สำนักงานเกษตรจังหวัดศรีสะเกษ (กรมส่งเสริมการเกษตร)",
  applicationName: "AGRI-TRACK",
};
export const viewport: Viewport = { themeColor: "#047857" };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (<html lang="th" suppressHydrationWarning><head><script dangerouslySetInnerHTML={{ __html: `try{var v=localStorage.getItem("agri-fs");if(/^[0-3]$/.test(v))document.documentElement.dataset.fs=v}catch(e){}` }} /></head><body className={body.variable}><ConfirmProvider>{children}</ConfirmProvider></body></html>);
}
