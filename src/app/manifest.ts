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
    // The colour of the app's own top bar, so the status bar above it reads as
    // one surface. Once the app is running, the theme-color meta in the root
    // layout takes over and follows the light/dark toggle.
    theme_color: "#ffffff",
    lang: "th",
    icons: [
      { src: "/pwa-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/pwa-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/pwa-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
