import Link from "next/link";
import { ArrowRight, CheckCircle2, ShieldCheck, Mail, FileText } from "lucide-react";
import { buttonVariants } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";

export default function LandingPage() {
  return (
    <div className="min-h-screen bg-background">
      <header className="border-b border-border bg-card/70 backdrop-blur">
        <div className="mx-auto flex h-16 max-w-5xl items-center justify-between px-5">
          <Link href="/" className="flex items-center gap-2 font-semibold tracking-tight">
            <span className="inline-flex h-6 w-6 items-center justify-center rounded-md bg-primary text-xs font-semibold text-primary-foreground">
              D
            </span>
            <span>Dryspell</span>
          </Link>
          <div className="flex items-center gap-3">
            <Link
              href="/login"
              className="text-sm text-muted-foreground transition-colors hover:text-foreground"
            >
              Sign in
            </Link>
            <Link href="/signup" className={buttonVariants({ size: "sm" })}>
              Start free
            </Link>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-5xl px-5 py-16 md:py-24">
        <section className="grid items-center gap-12 md:grid-cols-12">
          <div className="md:col-span-7">
            <p className="mb-4 text-xs font-medium uppercase tracking-[0.14em] text-muted-foreground">
              Early warning for freelancers and small agencies
            </p>
            <h1 className="text-balance text-3xl font-semibold leading-tight tracking-tight text-foreground md:text-5xl">
              Know which client is slipping — before they do.
            </h1>
            <p className="mt-5 max-w-xl text-base leading-relaxed text-muted-foreground md:text-lg">
              Connect your Gmail once. Every Monday, Dryspell scores each active client on reply
              latency, champion silence, message volume, and payment timing. You get a calm
              Green, Yellow, or Red report with concrete evidence and a draft waiting for your
              review.
            </p>
            <div className="mt-8 flex flex-wrap items-center gap-4">
              <Link href="/signup" className={buttonVariants({ size: "lg" })}>
                Connect Gmail free
                <ArrowRight className="h-4 w-4" />
              </Link>
              <span className="text-sm text-muted-foreground">
                Read-only access. Nothing is ever sent automatically.
              </span>
            </div>
          </div>

          <div className="md:col-span-5">
            <Card className="overflow-hidden border-stone-200">
              <div className="border-b border-border bg-stone-50 px-4 py-3 text-xs font-medium text-muted-foreground">
                Monday report preview · 5 active clients
              </div>
              <CardContent className="space-y-3 p-4">
                <div className="rounded-md border border-red-200 bg-red-50/70 p-3">
                  <div className="flex items-center justify-between">
                    <span className="text-sm font-medium text-foreground">Harbor Logistics</span>
                    <Badge variant="red" className="tabular-nums">28 · Red</Badge>
                  </div>
                  <p className="mt-1.5 text-xs text-red-900/90">
                    Reply time 6.7x slower · Champion silent 24d · Invoice 25d overdue
                  </p>
                </div>
                <div className="rounded-md border border-amber-200 bg-amber-50/70 p-3">
                  <div className="flex items-center justify-between">
                    <span className="text-sm font-medium text-foreground">Kestrel Robotics</span>
                    <Badge variant="yellow" className="tabular-nums">63 · Yellow</Badge>
                  </div>
                  <p className="mt-1.5 text-xs text-amber-900/90">
                    Reply time 2.3x slower · Down 14 pts over 14 days
                  </p>
                </div>
                <div className="rounded-md border border-emerald-200 bg-emerald-50/70 p-3">
                  <div className="flex items-center justify-between">
                    <span className="text-sm font-medium text-foreground">Linden Botanicals</span>
                    <Badge variant="green" className="tabular-nums">94 · Green</Badge>
                  </div>
                  <p className="mt-1.5 text-xs text-emerald-900/90">
                    Steady cadence · Last inbound 1 day ago
                  </p>
                </div>
              </CardContent>
            </Card>
          </div>
        </section>

        <section className="mt-20 border-t border-border pt-14">
          <div className="grid gap-8 md:grid-cols-3">
            <div className="space-y-2">
              <Mail className="h-5 w-5 text-muted-foreground" />
              <h2 className="text-sm font-semibold">Metadata only by design</h2>
              <p className="text-sm leading-relaxed text-muted-foreground">
                Dryspell reads timestamps, sender domains, and thread counts using Google&apos;s
                read-only Gmail scope. Email bodies and subjects are never stored.
              </p>
            </div>
            <div className="space-y-2">
              <CheckCircle2 className="h-5 w-5 text-muted-foreground" />
              <h2 className="text-sm font-semibold">Evidence, never a black box</h2>
              <p className="text-sm leading-relaxed text-muted-foreground">
                Every Yellow or Red client lists the exact numbers behind its score, from median
                reply gaps to overdue invoice days.
              </p>
            </div>
            <div className="space-y-2">
              <FileText className="h-5 w-5 text-muted-foreground" />
              <h2 className="text-sm font-semibold">Drafts wait for you</h2>
              <p className="text-sm leading-relaxed text-muted-foreground">
                Each Monday report prepares a calm check-in draft with one clear question and one
                date. You approve, edit, or dismiss everything yourself.
              </p>
            </div>
          </div>
        </section>

        <section className="mt-16 rounded-lg border border-border bg-card p-6 md:p-8">
          <div className="flex flex-col items-start justify-between gap-4 md:flex-row md:items-center">
            <div className="space-y-1">
              <p className="flex items-center gap-1.5 text-xs font-medium uppercase tracking-wider text-muted-foreground">
                <ShieldCheck className="h-4 w-4" />
                Built for small studios of 1 to 10
              </p>
              <p className="text-sm text-foreground">
                Placeholder social proof: early-access cohort of independent consultants and design
                studios tracking 3 to 50 retainers.
              </p>
            </div>
            <Link href="/signup" className={buttonVariants({ variant: "outline" })}>
              Create account
            </Link>
          </div>
        </section>
      </main>

      <footer className="border-t border-border py-8">
        <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-4 px-5 text-xs text-muted-foreground">
          <span>Dryspell — Weekly client weather reports</span>
          <div className="flex items-center gap-5">
            <Link href="/login" className="hover:text-foreground">Sign in</Link>
            <Link href="/signup" className="hover:text-foreground">Sign up</Link>
          </div>
        </div>
      </footer>
    </div>
  );
}
