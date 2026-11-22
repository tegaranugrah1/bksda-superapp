import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Portal Pegawai | BKSDA KALTIM",
};

export default function PortalLayout({ children }: { children: React.ReactNode }) {
  return children;
}
