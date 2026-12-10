import type { Metadata } from "next";
import { GalleryClient } from "@/components/GalleryClient";

export const metadata: Metadata = {
  title: "Media Vault",
  description:
    "Stream your Era V Farewell 1080p transition clips, inspect HD portrait packs, download files, and copy creator share links.",
};

export default function GalleryPage() {
  return <GalleryClient />;
}
