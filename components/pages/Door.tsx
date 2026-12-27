"use client";

import { useEffect, useState, useTransition, type ReactNode } from "react";
import { Moon, Sun } from "lucide-react";
import { Button, Entrance, HadiProvider, useHadi } from "hadi-ui";
import { SignInPage } from "hadi-ui/templates";
import { loginAction } from "@/app/login/actions";
import { AtcLogo } from "@/components/pages/AtcLogo";
import opens from "@/components/pages/signs/opens.webp";
import { keepTheme, useThemeChoice } from "@/components/themeChoice";
import { OPENED_COOKIE } from "@/lib/domain/opened";
import type { ThemeChoice } from "@/lib/domain/theme";

/** What stands around the sign-in: the look alone, since nobody is known yet. */
export function Door({ theme, children }: { theme: ThemeChoice | null; children: ReactNode }) {
  return <HadiProvider fullPage density="compact" locale="en-GB" theme={useThemeChoice(theme)}>{children}</HadiProvider>;
}

export function SignIn() {
  const { theme } = useHadi(), [error, setError] = useState(""), [busy, start] = useTransition(), dark = theme === "dark";
  // whoever signs in sees the opening again
  useEffect(() => { document.cookie = `${OPENED_COOKIE}=; path=/; Max-Age=0; SameSite=Lax`; }, []);
  const signIn = (email: string, password: string) => {
    const fd = new FormData();
    fd.set("email", email); fd.set("password", password);
    setError("");
    // signed in, it goes to the first page the person sees; it answers only a refusal
    start(async () => { const r = await loginAction(fd); if (r && !r.ok) setError(r.error); });
  };
  // the factory's own product being made behind the form; it is fetched after the form, and the logo stands there where it cannot be drawn
  return <Entrance scene={() => import("hadi-ui/scenes/transformers")} logo={<AtcLogo size={200} moves="still" />}>
    <link rel="prefetch" as="image" href={opens.src} media="(prefers-reduced-motion: no-preference)" />
    <SignInPage brand={<AtcLogo size={44} name="ATC" opens moves={busy ? "works" : "lives"} />} title="Production Control" sub="Sign in with your company account." nameLabel="Email" busy={busy} error={error || undefined} onSignIn={signIn}
      foot={<Button variant="quiet" icon={dark ? <Sun size={16} aria-hidden /> : <Moon size={16} aria-hidden />} onClick={() => keepTheme(dark ? "light" : "dark")}>{dark ? "Switch to light" : "Switch to dark"}</Button>} />
  </Entrance>;
}
