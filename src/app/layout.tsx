import type { Metadata, Viewport } from "next";
import { Noto_Sans_Thai } from "next/font/google";
import "./globals.css";

const notoThai = Noto_Sans_Thai({
  subsets: ["thai", "latin"],
  weight: ["400", "500", "600", "700"],
  variable: "--font-noto-thai",
  display: "swap",
});

/**
 * Deliberately without `user-scalable=no`: Chrome treats that as a hint it may
 * override, and it would take zoom away from the service report too. Pinching
 * is turned off where it is unwanted with `touch-action` in globals.css, which
 * is a rule rather than a request and can be lifted per page.
 *
 * `viewportFit: "cover"` is what makes `env(safe-area-inset-*)` non-zero on an
 * iPhone, so the tab bar can keep clear of the home indicator. The price is
 * that iOS stops insetting the page in landscape: every full-bleed surface
 * (the shell's bars, the drawer, main) pads itself with the insets instead.
 *
 * No `themeColor` here on purpose — see the script in the layout below.
 */
export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
};

/**
 * Runs before first paint, so neither theme ever flashes the other.
 *
 * The theme is the saved choice, or the device's own setting until one has
 * been made (a phone already in dark mode should not open on a white screen).
 * Only the storage read is inside the try: when storage is blocked the rest
 * still has to run.
 *
 * It also creates the theme-color meta — the browser's status bar, coloured to
 * match the app's top bar (--card). The tag is made here rather than exported
 * from `viewport` because the colour follows this app's theme, not the OS, and
 * React leaves a tag it did not render alone; one it rendered could be
 * duplicated when its content is changed under it. ThemeToggle keeps the tag
 * in step afterwards, with the same two colours.
 */
const THEME_SCRIPT =
  "(function(){var d=document.documentElement,t=null;" +
  "try{t=localStorage.getItem('theme')}catch(e){}" +
  "var k=t==='dark'||(!t&&!!window.matchMedia&&matchMedia('(prefers-color-scheme: dark)').matches);" +
  "if(k)d.classList.add('dark');" +
  "var m=document.createElement('meta');m.name='theme-color';" +
  "m.content=k?'#111a2c':'#ffffff';document.head.appendChild(m)})()";

export const metadata: Metadata = {
  title: "Unicloud CRM",
  description: "ระบบ CRM สำหรับทีมขายและบริการ Unicloud",
  // Added to an iPhone's home screen it opens full-screen, which is also what
  // lets iOS deliver push notifications to it (see app/manifest.ts).
  appleWebApp: { capable: true, title: "Unicloud", statusBarStyle: "default" },
  icons: { apple: "/apple-touch-icon.png" },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    // scroll-pt: below the sidebar layout the shell's top bar is sticky, so
    // anything scrolled into view has to stop short of it — the bar's own
    // height and a little air. Off again wherever the bar is not stuck: in the
    // sidebar layout, and on a phone held sideways (the same max-height rule
    // as the bar in app-shell). scroll-pb is the same for the tab bar fixed to
    // the bottom edge, so a link reached with Tab is not left behind it.
    // Because these are here, a scroll target adds only its own gap in
    // scroll-mt / scroll-mb, never a bar's height a second time.
    <html
      lang="th"
      className={`${notoThai.variable} h-full scroll-pt-[calc(4rem+env(safe-area-inset-top))] scroll-pb-[calc(3.5rem+env(safe-area-inset-bottom))] desk:scroll-pt-0 desk:scroll-pb-0 [@media(max-height:28rem)]:scroll-pt-0`}
      suppressHydrationWarning
    >
      <head>
        {/* Apply the theme before paint so dark mode never flashes light. */}
        <script dangerouslySetInnerHTML={{ __html: THEME_SCRIPT }} />
      </head>
      <body className="min-h-full">{children}</body>
    </html>
  );
}
