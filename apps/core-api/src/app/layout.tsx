export const metadata = {
  title: "AI Commerce OS",
  description: "Control Center & Core API",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="ar" dir="rtl">
      <body style={{ margin: 0, fontFamily: "'Cairo', system-ui, sans-serif", backgroundColor: "#05080F", color: "#F8FAFC" }}>
        {children}
      </body>
    </html>
  );
}
