import type { Metadata } from "next";
import { GalleryClient } from "@/components/GalleryClient";

export const metadata: Metadata = {
  title: "Media Vault",
  description:
    "Watch, download and share your Era V Farewell photos and videos.",
};

export default function GalleryPage() {
  return <GalleryClient />;
}
