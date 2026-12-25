import { AuthForm } from "@/components/auth/auth-form";

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ next?: string }>;
}) {
  const params = await searchParams;
  return (
    <main className="flex min-h-screen items-center justify-center bg-background px-5 py-12">
      <AuthForm mode="login" nextPath={params.next ?? "/board"} />
    </main>
  );
}
