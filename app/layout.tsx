import type { Metadata } from "next";
import "./globals.css";
export const metadata: Metadata = {
  title: "STI3D — Atelier d’impression",
  description: "Collection privée, impressions et filaments.",
  icons: {icon:"/favicon.svg?sti3d"},
};
export default function RootLayout({children}: {children: React.ReactNode}) {
  return <html lang="fr"><body>{children}</body></html>;
}
