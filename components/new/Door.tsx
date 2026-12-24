"use client";

import { useState, useTransition, type ReactNode } from "react";
import { Moon, Sun } from "lucide-react";
import { Button, HadiProvider, useHadi } from "hadi-next";
import { SignInPage } from "hadi-next/templates";
import { loginAction } from "@/app/login/actions";
import { keepTheme, useThemeChoice } from "@/components/themeChoice";
import type { ThemeChoice } from "@/lib/domain/theme";

/** What stands around the sign-in: the look alone, since nobody is known yet. */
export function Door({ theme, children }: { theme: ThemeChoice | null; children: ReactNode }) {
  return <HadiProvider fullPage density="compact" locale="en-GB" theme={useThemeChoice(theme)}>{children}</HadiProvider>;
}

export function SignIn() {
  const { theme } = useHadi(), [error, setError] = useState(""), [busy, start] = useTransition(), dark = theme === "dark";
  const signIn = (email: string, password: string) => {
    const fd = new FormData();
    fd.set("email", email); fd.set("password", password);
    setError("");
    // signed in, it goes to the first page the person sees; it answers only a refusal
    start(async () => { const r = await loginAction(fd); if (r && !r.ok) setError(r.error); });
  };
  return <SignInPage brand={<b className="new-brand">ATC</b>} title="Production Control" sub="Sign in with your company account." nameLabel="Email" busy={busy} error={error || undefined} onSignIn={signIn}
    foot={<Button variant="quiet" icon={dark ? <Sun size={16} aria-hidden /> : <Moon size={16} aria-hidden />} onClick={() => keepTheme(dark ? "light" : "dark")}>{dark ? "Switch to light" : "Switch to dark"}</Button>} />;
}
