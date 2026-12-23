"use client";

import { Moon, Sun } from "lucide-react";
import { keepTheme } from "@/components/themeChoice";

/** The light / dark choice, a row of the Setup menu; `icon`: a button of its own (the sign-in page). The initial class is applied before the paint by the inline script
 *  in the root layout; this flips it and keeps it. The icon is chosen by CSS (dark:), so no state is needed. */
export function ThemeToggle({ icon = false }: { icon?: boolean }) {
  function toggle() {
    const next = !document.documentElement.classList.contains("dark");
    document.documentElement.classList.toggle("dark", next);
    keepTheme(next ? "dark" : "light");
  }
  if (icon) {
    return (
      <button type="button" onClick={toggle} title="Toggle dark mode" aria-label="Toggle dark mode" className="shrink-0 rounded-md p-2 hover:bg-white/15 transition-colors">
        <Moon size={16} className="dark:hidden" /><Sun size={16} className="hidden dark:inline" />
      </button>
    );
  }
  return (
    <button type="button" role="menuitem" onClick={toggle} className="menu-row">
      <span className="contents dark:hidden"><Moon size={16} aria-hidden /> Switch to dark</span>
      <span className="hidden dark:contents"><Sun size={16} aria-hidden /> Switch to light</span>
    </button>
  );
}
