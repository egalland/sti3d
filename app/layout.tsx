import type { Metadata } from "next";
import "./globals.css";
export const metadata: Metadata = {
  title: "Strate 3D — Atelier d’impression",
  description: "Collection privée, impressions et filaments.",
  icons: {icon:"/favicon.svg"},
};
export default function RootLayout({children}: {children: React.ReactNode}) {
  return <html lang="fr"><body>{children}</body></html>;
}
