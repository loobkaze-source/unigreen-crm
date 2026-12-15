"use client";

import { useSyncExternalStore } from "react";
import { Moon, Sun } from "lucide-react";

/**
 * Light/dark toggle. The current theme lives on <html class="dark"> and in
 * localStorage("theme"); an inline script in the root layout applies it
 * before hydration so there is no flash. Until a choice is saved, that script
 * follows the device's own light/dark setting.
 */

// The browser's status-bar colour: the app's top bar (--card) in each theme.
// The root layout's script creates the meta tag with the same two values.
const THEME_COLOR = { light: "#ffffff", dark: "#111a2c" };

// The <html> class list is the source of truth — subscribe to it directly so
// the icon stays right even if something else flips the theme.
function subscribe(onChange: () => void) {
  const observer = new MutationObserver(onChange);
  observer.observe(document.documentElement, {
    attributes: true,
    attributeFilter: ["class"],
  });
  return () => observer.disconnect();
}

const isDark = () => document.documentElement.classList.contains("dark");

export function ThemeToggle({
  className,
  iconClassName = "h-4 w-4",
}: {
  className?: string;
  /** Size of the sun/moon — h-5 w-5 where it sits beside other 20px icons. */
  iconClassName?: string;
}) {
  const dark = useSyncExternalStore(subscribe, isDark, () => false);

  function toggle() {
    const next = !dark;
    document.documentElement.classList.toggle("dark", next);
    document
      .querySelector('meta[name="theme-color"]')
      ?.setAttribute("content", next ? THEME_COLOR.dark : THEME_COLOR.light);
    try {
      localStorage.setItem("theme", next ? "dark" : "light");
    } catch {
      // Private mode — theme just won't persist.
    }
  }

  return (
    <button
      type="button"
      onClick={toggle}
      className={className}
      title={dark ? "สลับเป็นโหมดสว่าง" : "สลับเป็นโหมดมืด"}
      aria-label="สลับธีมสว่าง/มืด"
    >
      {dark ? <Sun className={iconClassName} /> : <Moon className={iconClassName} />}
    </button>
  );
}
