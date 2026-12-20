import type { Metadata } from "next";
import Link from "next/link";
import { buttonVariants } from "@/components/ui/button-variants";
import { PublicShell } from "@/components/shared/PublicShell";

export const metadata: Metadata = {
  title: "Page not found",
  robots: { index: false },
};

// Shown for unknown URLs and every notFound() call (unknown or unpublished
// cookbooks and recipes included). There must be no loading.tsx above a
// public route, or the response streams with a 200 before notFound() runs.
export default function NotFound() {
  return (
    <PublicShell>
      <div className="space-y-6 py-10 text-center">
        <p className="font-heading text-6xl text-primary">404</p>
        <h1 className="text-4xl leading-tight tracking-[-0.02em]">Page not found</h1>
        <p className="mx-auto max-w-md text-muted-foreground">
          This page does not exist, or it is not shared publicly. Check the address, or start from
          one of these.
        </p>
        <div className="flex flex-wrap justify-center gap-3">
          <Link href="/" className={buttonVariants({ size: "lg" })}>
            Go home
          </Link>
          <Link href="/blog" className={buttonVariants({ variant: "outline", size: "lg" })}>
            Browse recipes
          </Link>
        </div>
      </div>
    </PublicShell>
  );
}
