import type { Metadata, Viewport } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Dezbatere · IPLT „Gheorghe Asachi”",
  description: "Dezbatere școlară – IPLT „Gheorghe Asachi”, Ungheni.",
};

export const viewport: Viewport = {
  themeColor: "#172b49",
  viewportFit: "cover",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="ro">
      <body>{children}</body>
    </html>
  );
}
