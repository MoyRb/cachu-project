import type { MetadataRoute } from "next";

type AppMode = "customer" | "kiosk" | "staff" | "driver";
const mode = (process.env.NEXT_PUBLIC_APP_MODE ?? "customer") as AppMode;

const ICONS: MetadataRoute.Manifest["icons"] = [
  { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png" },
  { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png" },
  { src: "/icons/icon-maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
];

const MANIFESTS: Record<AppMode, MetadataRoute.Manifest> = {
  customer: {
    name: "CACHUBURGER",
    short_name: "CACHUBURGER",
    description: "Pide tus hamburguesas favoritas",
    start_url: "/cliente",
    display: "standalone",
    theme_color: "#111111",
    background_color: "#111111",
    icons: ICONS,
  },
  kiosk: {
    name: "CACHUBURGER Kiosco",
    short_name: "Kiosco",
    description: "Terminal de pedidos CACHUBURGER",
    start_url: "/kiosco",
    display: "fullscreen",
    theme_color: "#111111",
    background_color: "#111111",
    icons: ICONS,
  },
  staff: {
    name: "CACHUBURGER Staff",
    short_name: "Staff",
    description: "Panel interno de CACHUBURGER",
    start_url: "/caja",
    display: "standalone",
    theme_color: "#1a1a2e",
    background_color: "#111111",
    icons: ICONS,
  },
  driver: {
    name: "CACHUBURGER Driver",
    short_name: "Driver",
    description: "App de repartos CACHUBURGER",
    start_url: "/driver/orders",
    display: "standalone",
    theme_color: "#0d4f3c",
    background_color: "#111111",
    icons: ICONS,
  },
};

export default function manifest(): MetadataRoute.Manifest {
  return MANIFESTS[mode] ?? MANIFESTS.customer;
}
