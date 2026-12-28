import type { MetadataRoute } from "next";
import { XLSX_TYPE } from "@/lib/domain/aiFiles";

// What makes the app installable on a phone, tablet or desktop: its name and
// icon on the home screen, and opening in its own window without the
// browser's bars. A manifest takes one colour, not one per theme: the dark
// theme's, which the opening window shows before the page paints its own.
export default function manifest(): MetadataRoute.Manifest {
  return {
    id: "/",
    name: "Steel Fabrication",
    short_name: "Steel Fabrication",
    description: "Arabian Transformers Co. — steel fabrication ERP system",
    start_url: "/",
    scope: "/",
    display: "standalone",
    orientation: "any",
    background_color: "#141414",
    theme_color: "#141414",
    // photos, files and words shared from another app of the phone (WhatsApp, the gallery) stand in the assistant's box (#1424)
    share_target: {
      action: "/ask/share", method: "POST", enctype: "multipart/form-data",
      params: { title: "title", text: "text", url: "url", files: [{ name: "files", accept: ["image/*", "application/pdf", XLSX_TYPE, ".xlsx"] }] },
    },
    icons: [
      { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/icons/maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
