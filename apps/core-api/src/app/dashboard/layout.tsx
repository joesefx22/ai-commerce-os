import type { Metadata } from "next";
import "./dashboard.css";

export const metadata: Metadata = {
  title: "غرفة العمليات | AI Commerce OS",
  description: "لوحة تحكم متعددة البراندات للعمليات والسوشيال ورادار الأنظمة",
};

export default function DashboardLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="dash-root" dir="rtl">
      <link rel="preconnect" href="https://fonts.googleapis.com" />
      <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous" />
      <link
        href="https://fonts.googleapis.com/css2?family=Cairo:wght@400;500;600;700;800&display=swap"
        rel="stylesheet"
      />
      {children}
    </div>
  );
}
