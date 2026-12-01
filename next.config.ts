import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  /* config options here */
  cacheComponents: true,
  // pdfkit อ่านไฟล์ฟอนต์ภายในของตัวเองตอนรัน จึงไม่ต้อง bundle · ฟอนต์ไทยและโลโก้ที่ฝังใน PDF (assets/) ต้องถูกรวมไปกับ serverless function
  serverExternalPackages: ["pdfkit"],
  outputFileTracingIncludes: { "/api/export-pdf": ["./assets/**/*"] },
  partialPrefetching: true,
  poweredByHeader: false,
  async headers() {
    return [{
      source: "/:path*",
      headers: [
        { key: "X-Content-Type-Options", value: "nosniff" },
        { key: "Strict-Transport-Security", value: "max-age=15552000" }, // บังคับ HTTPS (เบราว์เซอร์ไม่สนใจหากเปิดผ่าน HTTP)
        { key: "X-Frame-Options", value: "DENY" },
        { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
        { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
      ],
    }];
  },
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
