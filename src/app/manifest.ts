import type { MetadataRoute } from "next";

/**
 * Makes the CRM installable as an app ("Add to Home Screen"). On an iPhone,
 * being installed is what makes push notifications possible at all (iOS 16.4+);
 * on Android it just gives the technician an icon and a full-screen app.
 * Opens on "/", which takes a technician to งานของฉัน and anyone else to the
 * dashboard, as signing in does.
 */
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Unicloud CRM",
    short_name: "Unicloud",
    description: "ระบบ CRM สำหรับทีมขายและบริการ Unicloud",
    start_url: "/",
    scope: "/",
    display: "standalone",
    background_color: "#ffffff",
    theme_color: "#2563eb",
    lang: "th",
    icons: [
      { src: "/pwa-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/pwa-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/pwa-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
