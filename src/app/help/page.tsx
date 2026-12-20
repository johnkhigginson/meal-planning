import Link from "next/link";
import { prisma } from "@/lib/prisma";
import { getCurrentUser } from "@/lib/auth";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { buttonVariants } from "@/components/ui/button-variants";
import { cn } from "@/lib/utils";
import { PageContainer } from "@/components/shared/PageContainer";
import { PageHeader } from "@/components/shared/PageHeader";
import { PublicShell } from "@/components/shared/PublicShell";
import {
  CheckCircle2,
  Circle,
  UtensilsCrossed,
  Globe,
  Camera,
  FileText,
  BookOpen,
  Share2,
  MessageCircle,
  LayoutDashboard,
  Users,
  ArrowRight,
} from "lucide-react";

export const dynamic = "force-dynamic";

export const metadata = {
  title: "Help & getting started",
  description: "How to add recipes, build cookbooks and publish your recipe blog.",
  alternates: { canonical: "/help" },
};

interface Step {
  title: string;
  done: boolean;
  href: string;
  cta: string;
  detail: string;
}

export default async function HelpPage() {
  const user = await getCurrentUser();

  // Public for signed-out visitors: the guide without the personal checklist,
  // wrapped in the public chrome since AppShell shows no nav for them.
  if (!user) {
    return (
      <PublicShell>
        <div className="space-y-8">
          <div className="space-y-2">
            <h1 className="text-4xl leading-tight">Help &amp; getting started</h1>
            <p className="text-muted-foreground">
              A quick tour of how to add recipes, build cookbooks, and publish your blog.{" "}
              <Link href="/register" className="font-bold text-primary underline-offset-4 hover:underline">
                Create a free account
              </Link>{" "}
              to try it.
            </p>
          </div>
          <Guide />
        </div>
      </PublicShell>
    );
  }

  const householdId = user.householdId;

  // Same steps as Home's "Getting started", plus inviting family.
  const [recipeCount, pantryCount, mealEntryCount, groceryListCount, memberCount] = await Promise.all([
    prisma.recipe.count({ where: { householdId } }),
    prisma.inventoryItem.count({ where: { householdId } }),
    prisma.mealPlanEntry.count({ where: { mealPlan: { householdId } } }),
    prisma.groceryList.count({ where: { householdId } }),
    prisma.user.count({ where: { householdId } }),
  ]);

  const steps: Step[] = [
    {
      title: "Add or import a recipe",
      done: recipeCount > 0,
      href: "/recipes/new",
      cta: "Add a recipe",
      detail: "Type one in, paste a link or snap a photo.",
    },
    {
      title: "Set up your pantry",
      done: pantryCount > 0,
      href: "/pantry",
      cta: "Open pantry",
      detail: "Add what you have on hand.",
    },
    {
      title: "Make a meal plan",
      done: mealEntryCount > 0,
      href: "/meal-plan",
      cta: "Plan meals",
      detail: "Pick meals for the days ahead.",
    },
    {
      title: "Generate a grocery list",
      done: groceryListCount > 0,
      href: "/grocery-list",
      cta: "Open grocery list",
      detail: "Build it from your meal plan.",
    },
    {
      title: "Invite family",
      done: memberCount > 1,
      href: "/settings",
      cta: "Invite someone",
      detail: "Add people to your household so they can contribute recipes.",
    },
  ];

  const doneCount = steps.filter((s) => s.done).length;

  return (
    <PageContainer width="narrow">
      <PageHeader
        title="Help & getting started"
        description="A quick tour of how to add recipes, build cookbooks, and publish your blog."
      />

      {/* Live checklist */}
      <Card>
        <CardHeader>
          <CardTitle className="flex flex-wrap items-baseline justify-between gap-2 text-xl">
            <span>Your setup checklist</span>
            <span className="font-sans text-sm font-bold text-muted-foreground">
              <span className="font-heading text-base text-foreground tabular-nums">
                {doneCount} / {steps.length}
              </span>{" "}
              done
            </span>
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-2">
          {steps.map((step) => (
            <div
              key={step.title}
              className={`flex flex-col gap-3 rounded-xl border p-4 sm:flex-row sm:items-center sm:justify-between ${step.done ? "bg-leaf-soft/60" : "bg-card"}`}
            >
              <div className="flex items-start gap-3">
                {step.done ? (
                  <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-leaf-ink" aria-label="Done" />
                ) : (
                  <Circle className="mt-0.5 h-5 w-5 shrink-0 text-input" aria-label="Not done yet" />
                )}
                <div>
                  <p className={`text-sm font-bold ${step.done ? "text-muted-foreground" : ""}`}>
                    {step.title}
                  </p>
                  <p className="mt-0.5 text-sm text-muted-foreground">{step.detail}</p>
                </div>
              </div>
              {!step.done && (
                <Link
                  href={step.href}
                  className={cn(buttonVariants({ variant: "outline" }), "self-start sm:self-auto")}
                >
                  {step.cta}
                  <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                </Link>
              )}
            </div>
          ))}
        </CardContent>
      </Card>

      <Guide />
    </PageContainer>
  );
}

function Guide() {
  return (
    <>
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-xl">
            <UtensilsCrossed className="h-4 w-4 text-primary" /> Adding a recipe
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-3 text-sm leading-relaxed text-muted-foreground">
          <p>On the <Link href="/recipes/new" className="text-primary underline">Add recipe</Link> page, choose how to start: paste a link, snap or upload a photo, or type it in.</p>
          <ul className="space-y-2">
            <li className="flex gap-2"><UtensilsCrossed className="mt-0.5 h-4 w-4 shrink-0 text-primary" /><span><strong className="text-foreground">Type it in</strong>: add the name, ingredients, and steps yourself.</span></li>
            <li className="flex gap-2"><Globe className="mt-0.5 h-4 w-4 shrink-0 text-primary" /><span><strong className="text-foreground">Paste a link</strong>: paste a recipe URL and click <em>Import</em> to auto-fill the name, photo, ingredients, and steps.</span></li>
            <li className="flex gap-2"><Camera className="mt-0.5 h-4 w-4 shrink-0 text-primary" /><span><strong className="text-foreground">From a photo</strong>: snap or upload a photo of a recipe and it&apos;s read automatically.</span></li>
            <li className="flex gap-2"><FileText className="mt-0.5 h-4 w-4 shrink-0 text-primary" /><span><strong className="text-foreground">Import</strong>: on the Recipes page, open <strong className="text-foreground">Import</strong> to bring in recipes from <strong className="text-foreground">Google Drive</strong> or a Word, PDF or text file.</span></li>
          </ul>
          <p>Add a <strong className="text-foreground">photo</strong> by pasting an image link in the Photo field. It shows on the recipe and your blog. You can also set the recipe&apos;s <strong className="text-foreground">author</strong> (any household member).</p>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-xl">
            <BookOpen className="h-4 w-4 text-primary" /> Cookbooks &amp; publishing your blog
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-3 text-sm leading-relaxed text-muted-foreground">
          <p>Create a <Link href="/books" className="text-primary underline">cookbook</Link>, add recipes to it, then open it and press <strong className="text-foreground">Publish</strong>.</p>
          <p>Published cookbooks appear at a public address like <code className="rounded-md bg-muted px-1.5 py-0.5 text-xs text-foreground">/blog/your-cookbook</code> that anyone can read without logging in. Visitors can leave <span className="inline-flex items-center gap-1"><MessageCircle className="h-3.5 w-3.5" /> comments</span>, and you can delete any comment while signed in.</p>
          <p>Prefer to share privately? Use <span className="inline-flex items-center gap-1"><Share2 className="h-3.5 w-3.5" /> Share</span> on a recipe or cookbook for a private link.</p>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-xl">
            <LayoutDashboard className="h-4 w-4 text-primary" /> Make the app your own
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-3 text-sm leading-relaxed text-muted-foreground">
          <p>Not using meal planning, the pantry, or stores? Hide them: go to <Link href="/settings" className="text-primary underline">Settings → Kitchen → Preferences</Link> and turn off any sections you don&apos;t need. Recipes and Cookbooks always stay.</p>
          <p className="flex items-center gap-2"><Users className="h-4 w-4 text-primary" /> Invite family from Settings so everyone can add recipes to your shared collection.</p>
        </CardContent>
      </Card>
    </>
  );
}
