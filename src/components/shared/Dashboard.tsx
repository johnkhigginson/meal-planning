import { Card, CardContent } from "@/components/ui/card";
import { UtensilsCrossed, CalendarDays, ArrowRight, Globe, Users, Plus } from "lucide-react";
import Link from "next/link";
import Image from "next/image";
import { canOptimizeImage } from "@/lib/image";
import { prisma } from "@/lib/prisma";
import { parseHiddenNav } from "@/lib/nav";
import { cn } from "@/lib/utils";
import { buttonVariants } from "@/components/ui/button-variants";
import { PageContainer } from "./PageContainer";
import { PageHeader } from "./PageHeader";
import { TonightCard } from "./TonightCard";
import { GettingStarted } from "./GettingStarted";

interface DashboardProps {
  userId: number;
  householdId: number;
  name: string;
}

function greeting(): string {
  const h = new Date().getHours();
  if (h < 12) return "Good morning";
  if (h < 18) return "Good afternoon";
  return "Good evening";
}

// Show dinner first when a day has several meals planned.
const SLOT_ORDER: Record<string, number> = { DINNER: 0, LUNCH: 1, BREAKFAST: 2, SNACK: 3 };

export async function Dashboard({ userId, householdId, name }: DashboardProps) {
  const [
    me,
    recipeCount,
    cookbookCount,
    pantryCount,
    currentPlan,
    recentRecipes,
    publishedBooks,
    mealEntryCount,
    groceryListCount,
  ] = await Promise.all([
    prisma.user.findUnique({ where: { id: userId }, select: { hiddenNavItems: true } }),
    prisma.recipe.count({ where: { householdId } }),
    prisma.recipeBook.count({ where: { householdId } }),
    prisma.inventoryItem.count({ where: { householdId } }),
    prisma.mealPlan.findFirst({
      where: { householdId },
      orderBy: { weekStartDate: "desc" },
      include: {
        entries: {
          select: { date: true, mealSlot: true, customName: true, recipe: { select: { name: true } } },
        },
      },
    }),
    prisma.recipe.findMany({
      where: { householdId },
      orderBy: [{ updatedAt: "desc" }, { id: "desc" }],
      take: 6,
      select: { id: true, name: true, imageUrl: true, prepTimeMinutes: true, cookTimeMinutes: true },
    }),
    prisma.recipeBook.findMany({
      where: { householdId, isPublished: true, slug: { not: null } },
      select: {
        id: true,
        name: true,
        slug: true,
        _count: { select: { entries: true, subscribers: true } },
      },
      orderBy: { publishedAt: "desc" },
    }),
    // Getting-started checklist: any meal in any week, any grocery list.
    prisma.mealPlanEntry.count({ where: { mealPlan: { householdId } } }),
    prisma.groceryList.count({ where: { householdId } }),
  ]);

  const hidden = parseHiddenNav(me?.hiddenNavItems);
  const shows = (href: string) => !hidden.has(href);
  const firstName = name.trim().split(/\s+/)[0] || "there";
  const plannedCount = currentPlan?.entries.length ?? 0;

  // Seven days of the latest plan. Dates are SQL dates (UTC midnight), so
  // read them in UTC to avoid sliding a day in western time zones.
  const week = currentPlan
    ? Array.from({ length: 7 }, (_, i) => {
        const d = new Date(currentPlan.weekStartDate);
        d.setUTCDate(d.getUTCDate() + i);
        const key = d.toISOString().slice(0, 10);
        const meals = currentPlan.entries
          .filter((e) => e.date.toISOString().slice(0, 10) === key)
          .sort((a, b) => (SLOT_ORDER[a.mealSlot] ?? 9) - (SLOT_ORDER[b.mealSlot] ?? 9))
          .map((e) => e.recipe?.name ?? e.customName ?? "Meal");
        return {
          key,
          label: d.toLocaleDateString("en-US", { weekday: "short", day: "numeric", timeZone: "UTC" }),
          meals,
        };
      })
    : [];

  // One muted line of totals, each a link. Recipes & Cookbooks always show;
  // the rest follow the user's menu preferences so a hidden section doesn't
  // reappear on the home page.
  const stats = [
    { href: "/recipes", label: recipeCount === 1 ? "recipe" : "recipes", value: recipeCount, always: true },
    { href: "/books", label: cookbookCount === 1 ? "cookbook" : "cookbooks", value: cookbookCount, always: true },
    { href: "/pantry", label: pantryCount === 1 ? "pantry item" : "pantry items", value: pantryCount },
  ].filter((s) => s.always || shows(s.href));

  // A step for a section the user hid from their menu is left out, so the
  // checklist can still be completed.
  const gettingStarted = [
    { href: "/recipes/new", label: "Add or import a recipe", description: "Type one in, paste a link or snap a photo", done: recipeCount > 0, always: true },
    { href: "/pantry", label: "Set up your pantry", description: "Add what you have on hand", done: pantryCount > 0 },
    { href: "/meal-plan", label: "Make a meal plan", description: "Pick meals for the days ahead", done: mealEntryCount > 0 },
    { href: "/grocery-list", label: "Generate a grocery list", description: "Build it from your meal plan", done: groceryListCount > 0 },
  ]
    .filter((s) => s.always || shows(s.href))
    .map(({ href, label, description, done }) => ({ href, label, description, done }));

  const daysWithMeals = week.filter((d) => d.meals.length > 0);

  return (
    <PageContainer>
      <div className="space-y-3">
        <PageHeader
          title={`${greeting()}, ${firstName}`}
          description="Here's what's cooking this week."
          actions={
            <Link href="/recipes/new" className={buttonVariants({ size: "lg" })}>
              <Plus strokeWidth={2.5} />
              Add recipe
            </Link>
          }
        />
        <p className="text-sm text-muted-foreground">
          {stats.map((stat, i) => (
            <span key={stat.href}>
              {i > 0 && " · "}
              <Link href={stat.href} className="hover:text-foreground hover:underline">
                <span className="font-semibold tabular-nums">{stat.value}</span> {stat.label}
              </Link>
            </span>
          ))}
        </p>
      </div>

      {/* New-user checklist; hides itself once every step is done */}
      <GettingStarted userId={userId} steps={gettingStarted} />

      {/* This week, with tonight's meal as its first row */}
      {shows("/meal-plan") && (
        <section aria-labelledby="week-heading" className="space-y-4 rounded-2xl border bg-card p-5 sm:p-6">
          <div className="flex items-baseline justify-between gap-3">
            <h2 id="week-heading" className="font-heading text-2xl">
              This week
            </h2>
            <Link href="/meal-plan" className="text-sm font-semibold text-primary hover:underline">
              Open meal plan
            </Link>
          </div>
          {plannedCount > 0 ? (
            <>
              <TonightCard embedded />
              {/* From sm: a seven-day strip. On phones: only the days with meals. */}
              <ol className="hidden grid-cols-7 gap-2 sm:grid">
                {week.map((day) => (
                  <li
                    key={day.key}
                    className={cn(
                      "flex min-h-28 min-w-0 flex-col gap-1.5 rounded-xl p-3",
                      day.meals.length > 0 ? "bg-muted" : "border-[1.5px] border-dashed border-input"
                    )}
                  >
                    <span className="text-sm font-semibold text-muted-foreground capitalize">{day.label}</span>
                    {day.meals.length > 0 ? (
                      <>
                        <span className="line-clamp-2 text-sm leading-snug font-semibold">{day.meals[0]}</span>
                        {day.meals.length > 1 && (
                          <span className="text-xs text-muted-foreground">+{day.meals.length - 1} more</span>
                        )}
                      </>
                    ) : (
                      <span className="text-sm text-muted-foreground">Nothing planned</span>
                    )}
                  </li>
                ))}
              </ol>
              <div className="space-y-2 sm:hidden">
                <ol className="space-y-2">
                  {daysWithMeals.map((day) => (
                    <li key={day.key} className="flex items-baseline gap-3 rounded-xl bg-muted p-3">
                      <span className="w-14 shrink-0 text-sm font-semibold text-muted-foreground capitalize">
                        {day.label}
                      </span>
                      <span className="min-w-0 flex-1 text-sm leading-snug font-semibold">
                        {day.meals[0]}
                        {day.meals.length > 1 && (
                          <span className="font-normal text-muted-foreground"> +{day.meals.length - 1} more</span>
                        )}
                      </span>
                    </li>
                  ))}
                </ol>
                <Link href="/meal-plan" className="inline-block text-sm font-semibold text-primary hover:underline">
                  Plan the rest of the week
                </Link>
              </div>
            </>
          ) : (
            <Link
              href="/meal-plan"
              className="flex items-center gap-4 rounded-xl border-[1.5px] border-dashed border-input p-5 transition-colors hover:bg-muted"
            >
              <CalendarDays className="h-6 w-6 text-primary" />
              <div className="flex-1">
                <div className="font-semibold">Nothing planned yet</div>
                <div className="text-sm text-muted-foreground">Plan your week →</div>
              </div>
              <ArrowRight className="h-4 w-4 text-muted-foreground" />
            </Link>
          )}
        </section>
      )}

      {/* Recently added/updated recipes */}
      {recentRecipes.length > 0 && (
        <section aria-labelledby="recent-heading">
          <div className="mb-4 flex items-baseline justify-between">
            <h2 id="recent-heading" className="font-heading text-2xl">
              Recently added
            </h2>
            <Link href="/recipes" className="text-sm font-semibold text-primary hover:underline">
              All recipes
            </Link>
          </div>
          <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-6">
            {recentRecipes.map((r) => {
              const mins = (r.prepTimeMinutes ?? 0) + (r.cookTimeMinutes ?? 0);
              return (
                <Link
                  key={r.id}
                  href={`/recipes/${r.id}`}
                  className="card-lift group flex flex-col overflow-hidden rounded-2xl border bg-card"
                >
                  <div className="relative aspect-[4/3] w-full overflow-hidden bg-accent">
                    {r.imageUrl ? (
                      <Image
                        src={r.imageUrl}
                        alt=""
                        fill
                        sizes="(min-width: 1024px) 17vw, (min-width: 640px) 33vw, 50vw"
                        unoptimized={!canOptimizeImage(r.imageUrl)}
                        className="object-cover"
                      />
                    ) : (
                      <div className="flex h-full w-full items-center justify-center">
                        <UtensilsCrossed className="h-6 w-6 text-primary/50" />
                      </div>
                    )}
                  </div>
                  <div className="flex flex-col gap-0.5 p-3">
                    <p className="font-heading line-clamp-2 text-base leading-snug">{r.name}</p>
                    {mins > 0 && <p className="text-xs text-muted-foreground">{mins} min</p>}
                  </div>
                </Link>
              );
            })}
          </div>
        </section>
      )}

      {/* Published blogs with reach */}
      {publishedBooks.length > 0 && (
        <section aria-labelledby="blogs-heading">
          <h2 id="blogs-heading" className="mb-4 font-heading text-2xl">
            Your blogs
          </h2>
          <div className="grid gap-3 sm:grid-cols-2">
            {publishedBooks.map((b) => (
              <Card key={b.id}>
                <CardContent className="flex items-center gap-4">
                  <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-accent">
                    <Globe className="h-5 w-5 text-primary" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-sm font-semibold">{b.name}</div>
                    <div className="mt-0.5 flex items-center gap-3 text-xs text-muted-foreground">
                      <span className="flex items-center gap-1">
                        <UtensilsCrossed className="h-3 w-3" />
                        {b._count.entries} recipe{b._count.entries === 1 ? "" : "s"}
                      </span>
                      <span className="flex items-center gap-1">
                        <Users className="h-3 w-3" />
                        {b._count.subscribers} follower{b._count.subscribers === 1 ? "" : "s"}
                      </span>
                    </div>
                  </div>
                  <Link href={`/blog/${b.slug}`} className="shrink-0 text-sm font-semibold text-primary hover:underline">
                    View
                  </Link>
                </CardContent>
              </Card>
            ))}
          </div>
        </section>
      )}
    </PageContainer>
  );
}
