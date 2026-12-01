import fs from "node:fs";
import { describe, expect, it } from "vitest";

// กันโลโก้หายตอนจัดโฟลเดอร์/deploy: UI ใช้ public/ ส่วน PDF ใช้ assets/ และต้องเป็นไฟล์ PNG จริง
describe("ตราหน่วยงาน", () => {
  const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47]);
  it.each(["public/logo-doae.png", "assets/logo-doae.png", "app/icon.png", "app/apple-icon.png"])("%s มีอยู่และเป็น PNG", f => {
    expect(fs.existsSync(f)).toBe(true);
    expect(fs.readFileSync(f).subarray(0, 4).equals(PNG)).toBe(true);
  });
  it("next.config รวมโฟลเดอร์ assets เข้า PDF function", () => {
    expect(fs.readFileSync("next.config.ts", "utf8")).toContain("./assets/**/*");
  });
});
