"use client";

import * as React from "react";
import Link from "next/link";
import { createClient } from "@/lib/supabase/client";
import { Button } from "@/components/ui/button";
import { Input, Label } from "@/components/ui/form-controls";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

interface AuthFormProps {
  mode: "login" | "signup";
  nextPath?: string;
}

export function AuthForm({ mode, nextPath = "/board" }: AuthFormProps) {
  const [email, setEmail] = React.useState("");
  const [loading, setLoading] = React.useState(false);
  const [message, setMessage] = React.useState<string | null>(null);
  const [error, setError] = React.useState<string | null>(null);

  const supabase = React.useMemo(() => createClient(), []);

  async function handleMagicLink(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setLoading(true);
    setError(null);
    setMessage(null);

    const origin = window.location.origin;
    const redirectTo = `${origin}/api/auth/callback?next=${encodeURIComponent(nextPath)}`;

    const { error: authError } = await supabase.auth.signInWithOtp({
      email,
      options: { emailRedirectTo: redirectTo },
    });

    setLoading(false);
    if (authError) {
      setError(authError.message);
      return;
    }
    setMessage("Check your inbox for a sign-in link. It expires shortly.");
  }

  async function handleGoogleLogin() {
    setLoading(true);
    setError(null);
    const origin = window.location.origin;
    const redirectTo = `${origin}/api/auth/callback?next=${encodeURIComponent(nextPath)}`;

    const { error: authError } = await supabase.auth.signInWithOAuth({
      provider: "google",
      options: { redirectTo },
    });

    if (authError) {
      setLoading(false);
      setError(authError.message);
    }
  }

  return (
    <Card className="w-full max-w-md">
      <CardHeader>
        <div className="mb-2 flex items-center gap-2">
          <span className="inline-flex h-6 w-6 items-center justify-center rounded-md bg-primary text-xs font-semibold text-primary-foreground">
            D
          </span>
          <span className="text-sm font-semibold tracking-tight">Dryspell</span>
        </div>
        <CardTitle>{mode === "signup" ? "Create your account" : "Sign in to Dryspell"}</CardTitle>
        <CardDescription>
          {mode === "signup"
            ? "Start with a read-only Gmail connection and your first Monday weather report."
            : "Enter your work email for a sign-in link, or continue with Google."}
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <Button
          type="button"
          variant="outline"
          className="w-full"
          disabled={loading}
          onClick={handleGoogleLogin}
        >
          Continue with Google
        </Button>

        <div className="relative">
          <div className="absolute inset-0 flex items-center">
            <span className="w-full border-t border-border" />
          </div>
          <div className="relative flex justify-center text-xs uppercase">
            <span className="bg-card px-2 text-muted-foreground">or email link</span>
          </div>
        </div>

        <form onSubmit={handleMagicLink} className="space-y-3">
          <div className="space-y-1.5">
            <Label htmlFor="email">Email address</Label>
            <Input
              id="email"
              name="email"
              type="email"
              required
              autoComplete="email"
              placeholder="you@studio.com"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
          </div>
          <Button type="submit" className="w-full" disabled={loading}>
            {loading ? "Sending link..." : mode === "signup" ? "Send signup link" : "Send sign-in link"}
          </Button>
        </form>

        {message && (
          <p className="rounded-md border border-emerald-200 bg-emerald-50 p-3 text-xs text-emerald-800">
            {message}
          </p>
        )}
        {error && (
          <p className="rounded-md border border-red-200 bg-red-50 p-3 text-xs text-red-800">
            {error}
          </p>
        )}

        <p className="pt-1 text-center text-xs text-muted-foreground">
          {mode === "signup" ? (
            <>
              Already have an account?{" "}
              <Link href="/login" className="text-foreground underline underline-offset-4">
                Sign in
              </Link>
            </>
          ) : (
            <>
              New to Dryspell?{" "}
              <Link href="/signup" className="text-foreground underline underline-offset-4">
                Create an account
              </Link>
            </>
          )}
        </p>
      </CardContent>
    </Card>
  );
}
