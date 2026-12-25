import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Dryspell — Client Weather Report",
  description:
    "Early warning when a client is about to churn. Connect Gmail once for a weekly Green, Yellow, and Red client report built from email metadata.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body className="min-h-screen font-sans">{children}</body>
    </html>
  );
}
