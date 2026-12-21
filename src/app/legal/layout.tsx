import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Aviso legal y privacidad",
};

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
