import { Factory } from "lucide-react";
import { redirect } from "next/navigation";
import { BrandLogo } from "@/components/BrandLogo";
import { ThemeToggle } from "@/components/ThemeToggle";
import { getCurrentUser } from "@/lib/server/auth";
import { LoginForm } from "@/app/login/LoginForm";

export const metadata = { title: "Sign in — Production Control | ATC" };

export default async function LoginPage() {
  const user = await getCurrentUser();
  if (user) redirect("/");
  return (
    <div className="login-shell">
      <div className="login-brand">
        <BrandLogo white eager className="login-logo" />
        <div>
          <p className="login-kicker">Steel fabrication ERP</p>
          <p className="login-headline">Production Control</p>
          <p className="login-caption">Plan orders and track production from cutting to delivery.</p>
        </div>
      </div>
      <div className="login-pane">
        <div className="login-theme"><ThemeToggle icon /></div>
        <div className="login-card">
          <div className="login-mark"><Factory size={26} strokeWidth={1.8} aria-hidden /></div>
          <h1>Sign in</h1>
          <p className="mt-2 text-read text-muted">Use your company account to continue.</p>
          <LoginForm />
        </div>
        <p className="login-foot">© {new Date().getFullYear()} Arabian Transformers Co.</p>
      </div>
    </div>
  );
}
