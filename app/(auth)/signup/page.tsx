import { AuthForm } from "@/components/auth/auth-form";

export default function SignupPage() {
  return (
    <main className="flex min-h-screen items-center justify-center bg-background px-5 py-12">
      <AuthForm mode="signup" nextPath="/inbox-connect" />
    </main>
  );
}
