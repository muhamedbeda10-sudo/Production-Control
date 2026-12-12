"use client";

import { useState, useTransition } from "react";
import { ArrowRight, Eye, EyeOff, LockKeyhole, Mail } from "lucide-react";
import { Button, FormError, IconButton, Input } from "@/components/primitives";
import { loginAction } from "./actions";

// The sign-in form: an email, a password that can be shown while it is typed,
// and the one reason a sign-in failed, right where it failed.

export function LoginForm() {
  const [error, setError] = useState<string | null>(null);
  const [show, setShow] = useState(false);
  const [pending, startTransition] = useTransition();

  function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    setError(null);
    startTransition(async () => {
      const res = await loginAction(fd);
      if (res && !res.ok) setError(res.error);
    });
  }

  return (
    <form onSubmit={onSubmit} className="login-form">
      <div>
        <label htmlFor="login-email">Email address</label>
        <div className="login-control">
          <Mail size={18} aria-hidden />
          <Input id="login-email" name="email" type="email" autoComplete="username"
            required autoFocus placeholder="name@company.com" />
        </div>
      </div>
      <div>
        <label htmlFor="login-password">Password</label>
        <div className="login-control">
          <LockKeyhole size={18} aria-hidden />
          <Input id="login-password" name="password" type={show ? "text" : "password"}
            autoComplete="current-password" required placeholder="Enter your password" />
          <IconButton
            icon={show ? EyeOff : Eye}
            label={show ? "Hide the password" : "Show the password"}
            size="md"
            onClick={() => setShow((v) => !v)}
          />
        </div>
      </div>
      <FormError error={error} />
      <Button type="submit" variant="primary" busy={pending} busyLabel="Signing in…">
        Sign in <ArrowRight size={18} aria-hidden />
      </Button>
    </form>
  );
}
