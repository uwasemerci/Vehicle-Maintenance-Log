import type { Metadata } from "next";

import "./globals.css";

export const metadata: Metadata = {
  title: "Vehicle Maintenance Log",
  description: "Manage vehicles, maintenance history and annual service costs.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
