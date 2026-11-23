import { BrandLogo } from "@/components/BrandLogo";
import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/server/auth";
import { LoginForm } from "./LoginForm";
import { Transformer } from "./Transformer";

export const metadata = { title: "Sign in — Steel Fabrication" };

// The door, split in two on a laptop: the company's side in the sidebar's
// slate — the logo, a transformer at work, what this is, the plant's three
// steps — and the form on
// the page's own grey. On a phone, the form alone in its card.
export default async function LoginPage() {
  const user = await getCurrentUser();
  if (user) redirect("/");
  return (
    <div className="login-shell">
      <aside className="login-brand" aria-hidden>
        <BrandLogo white eager className="w-[210px] h-auto" />
        <div className="login-brand-body">
          <Transformer />
          <p className="login-kicker">Steel Fabrication · ERP</p>
          <p className="login-headline">Plan, track and close every order — from the cut to the delivery.</p>
          <ul className="login-points">
            <li>Weekly and monthly plans, order by order</li>
            <li>Every department&apos;s output, shift by shift</li>
            <li>Material, consumables and the close-out log</li>
          </ul>
        </div>
        <p className="login-foot">Arabian Transformers Co.</p>
      </aside>
      <div className="login-pane">
        <div className="login-card">
          <div className="flex justify-center mb-6 lg:hidden">
            <BrandLogo eager className="logo-on-light w-[200px] h-auto" />
            <BrandLogo white eager className="logo-on-dark w-[200px] h-auto" />
          </div>
          <h1 className="text-xl font-bold leading-tight">Sign in</h1>
          <p className="text-sm text-muted mt-1 mb-6">Steel Fabrication ERP · use your company account</p>
          <LoginForm />
          <p className="mt-6 text-center text-[11px] text-muted">Arabian Transformers Co. · Steel Fabrication</p>
        </div>
      </div>
    </div>
  );
}
