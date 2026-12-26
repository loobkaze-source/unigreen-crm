"use client";

import { useEffect } from "react";

/**
 * Keeps the browser's status-bar colour on the skin's own --card. The root
 * script and ThemeToggle write the standard colours; this runs after both, and
 * puts the standard one back when the skin goes away (sign-out).
 */
export function SkinStatusBar() {
  useEffect(() => {
    const root = document.documentElement;
    const meta = () => document.querySelector('meta[name="theme-color"]');
    const sync = () =>
      meta()?.setAttribute("content", getComputedStyle(root).getPropertyValue("--card").trim());
    sync();
    const observer = new MutationObserver(sync);
    observer.observe(root, { attributes: true, attributeFilter: ["class"] });
    return () => {
      observer.disconnect();
      meta()?.setAttribute("content", root.classList.contains("dark") ? "#111a2c" : "#ffffff");
    };
  }, []);
  return null;
}
