"use client";

import { useState, useEffect, Suspense } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { PageLoader } from "@/components/shared/PageLoader";
import { Button, buttonVariants } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { EmptyState } from "@/components/shared/EmptyState";
import { MoreMenu } from "@/components/shared/MoreMenu";
import { PageContainer } from "@/components/shared/PageContainer";
import { PageHeader } from "@/components/shared/PageHeader";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { AlertTriangle, Check, ChevronDown, DollarSign, Loader2, Plus, RefreshCw, ShoppingCart, Store, Tag, Trash2 } from "lucide-react";
import Link from "next/link";
import { toast } from "sonner";
import { INGREDIENT_CATEGORIES } from "@/lib/constants";
import { formatDate, getMonday, weekRangeLabel } from "@/lib/meal-plan";
import { formatAmount, formatIngredient, formatIngredientLine } from "@/lib/ingredient-format";
import { cn } from "@/lib/utils";

interface GroceryListItem {
  id: number;
  ingredientId: number;
  quantity: number;
  unitId: number;
  checked: boolean;
  inInventory: number;
  needed: number;
  ingredient: { id: number; name: string; category: string | null };
  unit: { id: number; abbreviation: string };
}

interface GroceryList {
  id: number;
  name: string;
  createdAt: string;
  mealPlanId: number | null;
  mealPlan: { weekStartDate: string } | null;
  items: GroceryListItem[];
  // The week's planned recipes and the ingredients each one needs.
  recipes: { id: number; name: string; ingredientIds: number[] }[];
  // The plan no longer adds up to this list.
  planChanged: boolean;
}

type ListView = "aisle" | "recipe";
const VIEW_STORAGE_KEY = "groceryListView";

interface ListSection {
  key: string;
  title: string;
  rows: { item: GroceryListItem; note?: string }[];
}

// Aisles in store-walk order. A category outside the known list sorts just
// before "Other".
function groupByAisle(items: GroceryListItem[]): ListSection[] {
  const order = (c: string) => {
    const i = (INGREDIENT_CATEGORIES as readonly string[]).indexOf(c);
    return i === -1 ? INGREDIENT_CATEGORIES.length - 1.5 : i;
  };
  const byCategory = new Map<string, GroceryListItem[]>();
  for (const item of items) {
    const category = item.ingredient.category || "Other";
    byCategory.set(category, [...(byCategory.get(category) ?? []), item]);
  }
  return [...byCategory]
    .sort(([a], [b]) => order(a) - order(b) || a.localeCompare(b))
    .map(([category, rows]) => ({
      key: `aisle-${category}`,
      title: category,
      rows: rows.map((item) => ({ item })),
    }));
}

// One section per planned recipe. An item several recipes share shows under
// each, with the total to buy and a note naming the others; checking it off
// anywhere checks it off everywhere.
function groupByRecipe(list: GroceryList, items: GroceryListItem[]): ListSection[] {
  const recipesFor = new Map<number, { id: number; name: string }[]>();
  for (const recipe of list.recipes) {
    for (const id of recipe.ingredientIds) {
      recipesFor.set(id, [...(recipesFor.get(id) ?? []), recipe]);
    }
  }
  const sections: ListSection[] = list.recipes
    .map((recipe) => ({
      key: `recipe-${recipe.id}`,
      title: recipe.name,
      rows: items
        .filter((item) => recipe.ingredientIds.includes(item.ingredientId))
        .map((item) => {
          const others = (recipesFor.get(item.ingredientId) ?? [])
            .filter((r) => r.id !== recipe.id)
            .map((r) => r.name);
          return { item, note: others.length > 0 ? `also for ${others.join(", ")}` : undefined };
        }),
    }))
    .filter((section) => section.rows.length > 0);

  const unmatched = items.filter((item) => !recipesFor.has(item.ingredientId));
  if (unmatched.length > 0) {
    sections.push({ key: "recipe-other", title: "Other items", rows: unmatched.map((item) => ({ item })) });
  }
  return sections;
}

interface GroceryListSummary {
  id: number;
  name: string;
  createdAt: string;
  mealPlanId: number | null;
  mealPlan: { weekStartDate: string } | null;
  _count: { items: number };
}

// The plan the page follows: this week's, or next week's when only that one
// has recipes planned.
interface CurrentPlan {
  id: number | null;
  weekStartDate: string;
  recipeMeals: number;
  upcoming: boolean;
}

interface Overview {
  lists: GroceryListSummary[];
  currentPlan: CurrentPlan;
  // Newest list made from the current plan, if any.
  currentListId: number | null;
}

function startedLabel(createdAt: string): string {
  return new Date(createdAt).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
}

// Where a list came from, for the picker and under the heading.
function listSource(list: { createdAt: string; mealPlan: { weekStartDate: string } | null }): string {
  return list.mealPlan
    ? `Meal plan for ${weekRangeLabel(list.mealPlan.weekStartDate)}`
    : `Started ${startedLabel(list.createdAt)}, not from a meal plan`;
}

export default function GroceryListPage() {
  return (
    <Suspense fallback={<PageLoader />}>
      <GroceryListContent />
    </Suspense>
  );
}

interface ShoppingStore {
  storeId: number;
  storeName: string;
  price: number;
  unitPrice: number;
}

interface ShoppingItem {
  ingredientId: number;
  ingredientName: string;
  needed: number;
  unitAbbr: string;
  amount: string;
  bestStore: ShoppingStore | null;
  allStores: ShoppingStore[];
}

interface ShoppingResult {
  byStore: Record<string, ShoppingItem[]>;
  totalEstimate: number;
  storeCount: number;
}

function GroceryListContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const listId = searchParams.get("id");
  // undefined while loading; null when the list in the URL doesn't exist.
  const [loadedList, setLoadedList] = useState<GroceryList | null | undefined>(undefined);
  const [overview, setOverview] = useState<Overview | null>(null);
  const [overviewFailed, setOverviewFailed] = useState(false);
  const [busy, setBusy] = useState<"generate" | "new" | null>(null);
  const [newItem, setNewItem] = useState("");
  const [addingItem, setAddingItem] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  // Per-row aisle buttons only show while editing aisles.
  const [editAisles, setEditAisles] = useState(false);
  // Price results carry their list id, so a slow response for one list never
  // shows up under another.
  const [shoppingFor, setShoppingFor] = useState<{ listId: number; result: ShoppingResult } | null>(null);
  const [loadingShopping, setLoadingShopping] = useState(false);
  // Remembered per browser; storage can be missing (private windows).
  const [view, setView] = useState<ListView>(() => {
    try {
      return localStorage.getItem(VIEW_STORAGE_KEY) === "recipe" ? "recipe" : "aisle";
    } catch {
      return "aisle";
    }
  });

  function changeView(next: ListView) {
    setView(next);
    try {
      localStorage.setItem(VIEW_STORAGE_KEY, next);
    } catch {
      // Not remembered; the view still switches.
    }
  }

  // "This week" is the cook's own week, so the Monday comes from their clock.
  async function fetchOverview(): Promise<Overview | null> {
    const weekOf = formatDate(getMonday(new Date()));
    return fetch(`/api/grocery-lists?weekOf=${weekOf}`)
      .then((r) => (r.ok ? r.json() : null))
      .catch(() => null);
  }

  async function refreshOverview() {
    const data = await fetchOverview();
    if (data) setOverview(data);
  }

  useEffect(() => {
    let cancelled = false;
    fetchOverview().then((data) => {
      if (cancelled) return;
      if (data) setOverview(data);
      else setOverviewFailed(true);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  // With no list in the URL (the nav link), open the list for the current
  // plan. An older week's list is never opened by default; it stays in the
  // picker.
  const currentListId = overview?.currentListId ?? null;
  useEffect(() => {
    if (!listId && currentListId) {
      router.replace(`/grocery-list?id=${currentListId}`);
    }
  }, [listId, currentListId, router]);

  useEffect(() => {
    if (!listId) return;
    let cancelled = false;
    fetch(`/api/grocery-lists/${listId}`)
      .then((r) => (r.ok ? r.json() : null))
      .catch(() => null)
      .then((data) => {
        if (cancelled) return;
        setLoadedList(data);
      });
    return () => {
      cancelled = true;
    };
  }, [listId]);

  // Parse the id the way the API does, so "?id=012" still matches list 12.
  const wantedId = listId ? parseInt(listId, 10) : NaN;
  const current = loadedList && loadedList.id === wantedId ? loadedList : null;
  const loading = listId
    ? loadedList === undefined || (loadedList !== null && loadedList.id !== wantedId)
    : !overviewFailed && (overview === null || overview.currentListId !== null);
  const shopping = shoppingFor && current && shoppingFor.listId === current.id ? shoppingFor.result : null;
  const lists = overview?.lists ?? null;
  const currentPlan = overview?.currentPlan ?? null;
  const planLabel = currentPlan?.upcoming ? "next week's plan" : "this week's plan";

  async function deleteList() {
    if (!current) return;
    const res = await fetch(`/api/grocery-lists/${current.id}`, { method: "DELETE" });
    setDeleteOpen(false);
    if (!res.ok) return;
    setOverview((prev) => prev && {
      ...prev,
      lists: prev.lists.filter((l) => l.id !== current.id),
      currentListId: prev.currentListId === current.id ? null : prev.currentListId,
    });
    router.replace("/grocery-list");
    refreshOverview();
  }

  // Builds (or rewrites) the list for the current plan and opens it.
  async function generateFromPlan() {
    if (!currentPlan?.id) return;
    setBusy("generate");
    const res = await fetch(`/api/meal-plans/${currentPlan.id}/grocery-list`, { method: "POST" }).catch(() => null);
    if (res?.ok) {
      const data: { groceryListId: number } = await res.json();
      await refreshOverview();
      // Regenerating rewrites the open list in place, so the URL may not change.
      if (current?.id === data.groceryListId) await reloadList(data.groceryListId);
      else router.push(`/grocery-list?id=${data.groceryListId}`);
    } else {
      toast.error("Couldn't make the list. Please try again.");
    }
    setBusy(null);
  }

  async function startNewList() {
    setBusy("new");
    const res = await fetch("/api/grocery-lists", { method: "POST" }).catch(() => null);
    if (res?.ok) {
      const data: { groceryListId: number } = await res.json();
      await refreshOverview();
      router.push(`/grocery-list?id=${data.groceryListId}`);
    } else {
      toast.error("Couldn't start a new list. Please try again.");
    }
    setBusy(null);
  }

  async function addItem(e: React.FormEvent) {
    e.preventDefault();
    if (!current || !newItem.trim()) return;
    const listId = current.id;
    setAddingItem(true);
    const res = await fetch(`/api/grocery-lists/${listId}/items`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text: newItem }),
    }).catch(() => null);
    if (res?.ok) {
      setNewItem("");
      await reloadList(listId);
    } else {
      const data = await res?.json().catch(() => null);
      toast.error(data?.error ?? "Couldn't add that item. Please try again.");
    }
    setAddingItem(false);
  }

  // Reload the list after a failed save so the screen matches what's stored.
  // A reply that lands after the cook switched lists is dropped.
  async function reloadList(id: number) {
    const data = await fetch(`/api/grocery-lists/${id}`)
      .then((r) => (r.ok ? r.json() : null))
      .catch(() => null);
    if (data) setLoadedList((prev) => (prev && prev.id === id ? data : prev));
  }

  // Check marks change on screen at once, which matters when tapping through a
  // list in the store. Server responses are ignored so quick taps can't
  // overwrite each other out of order.
  async function toggleItem(itemId: number, checked: boolean) {
    if (!current) return;
    const listId = current.id;
    setLoadedList((prev) =>
      prev && {
        ...prev,
        items: prev.items.map((i) => (i.id === itemId ? { ...i, checked } : i)),
      }
    );
    const res = await fetch(`/api/grocery-lists/${listId}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ itemId, checked }),
    }).catch(() => null);
    if (!res?.ok) reloadList(listId);
  }

  // The aisle belongs to the ingredient, so the change also applies to future
  // lists.
  async function changeAisle(ingredientId: number, category: string) {
    if (!current) return;
    const item = current.items.find((i) => i.ingredientId === ingredientId);
    if ((item?.ingredient.category ?? "Other") === category) return;
    const listId = current.id;
    setLoadedList((prev) =>
      prev && {
        ...prev,
        items: prev.items.map((i) =>
          i.ingredientId === ingredientId ? { ...i, ingredient: { ...i.ingredient, category } } : i
        ),
      }
    );
    const res = await fetch(`/api/ingredients/${ingredientId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ category }),
    }).catch(() => null);
    if (!res?.ok) reloadList(listId);
  }

  async function findBestPrices() {
    if (!current) return;
    const listId = current.id;
    setLoadingShopping(true);
    const res = await fetch("/api/shopping-list", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ groceryListId: listId }),
    }).catch(() => null);
    if (res?.ok) {
      setShoppingFor({ listId, result: await res.json() });
    }
    setLoadingShopping(false);
  }

  if (loading) return <PageLoader />;

  const listPicker = lists && lists.length > 0 && (lists.length > 1 || !current) && (
    <Select
      value={current ? String(current.id) : undefined}
      onValueChange={(v) => v && router.push(`/grocery-list?id=${v}`)}
    >
      <SelectTrigger className="w-full sm:w-72" aria-label="Saved grocery lists">
        <SelectValue placeholder="Open a saved list">{current?.name ?? null}</SelectValue>
      </SelectTrigger>
      <SelectContent>
        {lists.map((l) => (
          <SelectItem key={l.id} value={String(l.id)}>
            <span className="flex flex-col">
              <span>
                {l.name}
                {l.mealPlanId !== null && l.mealPlanId === currentPlan?.id && (
                  <span className="font-bold text-primary"> · {currentPlan.upcoming ? "next week" : "this week"}</span>
                )}
              </span>
              <span className="text-xs text-muted-foreground">
                {listSource(l)} · {l._count.items} item{l._count.items !== 1 ? "s" : ""}
              </span>
            </span>
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );

  // The ways forward from an old or empty screen. Only the empty screen
  // offers a blank list; an open list has "Start a new list" in its menu.
  const canGenerate = !!currentPlan?.id && currentPlan.recipeMeals > 0;
  const planActions = (withNewList: boolean) => (
    <div className="flex flex-wrap gap-2 print:hidden">
      {canGenerate ? (
        <Button onClick={generateFromPlan} disabled={busy !== null}>
          {busy === "generate" ? <Loader2 className="animate-spin" /> : <RefreshCw />}
          Update from meal plan
        </Button>
      ) : (
        <Link href="/meal-plan" className={cn(buttonVariants())}>
          Plan this week
        </Link>
      )}
      {withNewList && (
        <Button variant="outline" onClick={startNewList} disabled={busy !== null}>
          {busy === "new" ? <Loader2 className="animate-spin" /> : <Plus />}
          Start a new list
        </Button>
      )}
    </div>
  );

  if (!current) {
    const emptyDescription = currentPlan
      ? canGenerate
        ? `${weekRangeLabel(currentPlan.weekStartDate)}: ${currentPlan.recipeMeals} meal${currentPlan.recipeMeals !== 1 ? "s" : ""} with recipes planned. Make a list of what to buy for them, or start a blank list.`
        : `${weekRangeLabel(currentPlan.weekStartDate)}: no meals with recipes planned yet. Add some to your meal plan, or start a blank list.`
      : "Couldn't load your grocery lists. Please refresh the page.";
    return (
      <PageContainer width="narrow">
        <PageHeader title="Grocery list" />
        {listId && (
          <p className="rounded-2xl bg-muted px-4 py-3 text-sm text-muted-foreground">
            That grocery list isn&apos;t available. It may have been deleted.
          </p>
        )}
        <EmptyState
          icon={ShoppingCart}
          title={currentPlan ? (currentPlan.upcoming ? "Next week's plan" : "This week's plan") : "No list yet"}
          description={
            <>
              {/* First visit: say what the page is for. */}
              {lists?.length === 0 && (
                <span className="mb-2 block">
                  Your grocery list adds up what you need for the meals you plan and shows what is
                  already in your pantry. You can also keep a list by hand.
                </span>
              )}
              {emptyDescription}
            </>
          }
        >
          {currentPlan && planActions(true)}
        </EmptyState>
        {listPicker && (
          <div className="space-y-2">
            <h2 className="text-sm font-semibold">Older lists</h2>
            {listPicker}
          </div>
        )}
      </PageContainer>
    );
  }

  const list = current;
  // A week's list is out of date when it's for another week than the one the
  // page follows, or when that week's plan has changed since.
  const otherWeek = list.mealPlanId !== null && !!currentPlan && list.mealPlanId !== currentPlan.id;
  const outOfDate = otherWeek || list.planChanged;
  // An item with no amount ("salt, to taste") still needs buying unless the
  // pantry has some.
  const toBuy = (i: GroceryListItem) => i.needed > 0 || (i.quantity <= 0 && i.inInventory <= 0);
  const needToBuy = list.items.filter(toBuy);
  const alreadyHave = list.items.filter((i) => !toBuy(i));
  const sections = view === "recipe" ? groupByRecipe(list, needToBuy) : groupByAisle(needToBuy);

  const checkedCount = needToBuy.filter((i) => i.checked).length;
  const summary = [
    listSource(list),
    `${checkedCount} of ${needToBuy.length} checked`,
    alreadyHave.length > 0 ? `${alreadyHave.length} already in pantry` : null,
  ]
    .filter(Boolean)
    .join(" · ");

  return (
    <PageContainer width="narrow">
      <PageHeader
        title="Grocery list"
        description={
          <div className="space-y-2">
            {listPicker || <p>{list.name}</p>}
            <p className="text-sm tabular-nums">{summary}</p>
          </div>
        }
        actions={
          <div className="flex items-center gap-2 print:hidden">
            <Button variant="outline" size="lg" onClick={findBestPrices} disabled={loadingShopping || needToBuy.length === 0}>
              {loadingShopping ? <Loader2 className="animate-spin" /> : <DollarSign className="text-primary" />}
              Find best prices
            </Button>
            <MoreMenu>
              <DropdownMenuItem onClick={startNewList} disabled={busy !== null}>
                {busy === "new" ? <Loader2 className="animate-spin" /> : <Plus />}
                Start a new list
              </DropdownMenuItem>
              <DropdownMenuItem variant="destructive" onClick={() => setDeleteOpen(true)}>
                <Trash2 />
                Delete this list
              </DropdownMenuItem>
            </MoreMenu>
          </div>
        }
      />

      <Dialog open={deleteOpen} onOpenChange={setDeleteOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Delete this list?</DialogTitle>
            <DialogDescription>“{list.name}” will be deleted. This can&apos;t be undone.</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setDeleteOpen(false)}>
              Cancel
            </Button>
            <Button variant="destructive" onClick={deleteList}>
              Delete
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {outOfDate && currentPlan && (
        <div role="status" className="space-y-3 rounded-2xl bg-brand-soft px-4 py-3.5 print:hidden">
          <p className="flex items-start gap-2 text-sm">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
            <span>
              <span className="font-bold">Out of date. </span>
              {otherWeek && list.mealPlan
                ? `This list is for ${weekRangeLabel(list.mealPlan.weekStartDate)}, not ${planLabel} (${weekRangeLabel(currentPlan.weekStartDate)}).`
                : "The meal plan changed after this list was made."}
              {!canGenerate && ` Nothing with a recipe is planned for ${weekRangeLabel(currentPlan.weekStartDate)} yet.`}
            </span>
          </p>
          {planActions(false)}
        </div>
      )}

      {/* Lists not tied to a plan take items typed in by hand */}
      {list.mealPlanId === null && (
        <form onSubmit={addItem} className="flex flex-col gap-2 sm:flex-row print:hidden">
          <Input
            value={newItem}
            onChange={(e) => setNewItem(e.target.value)}
            placeholder="Add an item, like 2 lb chicken"
            aria-label="Add an item"
            maxLength={200}
            className="flex-1"
          />
          <Button type="submit" className="w-full sm:w-auto" disabled={addingItem || !newItem.trim()}>
            {addingItem ? <Loader2 className="animate-spin" /> : <Plus />}
            Add
          </Button>
        </form>
      )}

      {list.items.length === 0 && (
        <p className="text-sm text-muted-foreground">
          {list.mealPlanId === null
            ? "This list is empty. Add what you need above."
            : "Nothing to buy for this plan yet."}
        </p>
      )}

      {/* Smart shopping results */}
      {shopping && (
        <details className="group rounded-2xl border bg-card px-4 py-3 text-sm" open>
          <summary className="flex cursor-pointer list-none items-center gap-2 font-semibold [&::-webkit-details-marker]:hidden">
            <Store className="h-4 w-4 shrink-0 text-leaf-ink" aria-hidden="true" />
            Best prices · ~${shopping.totalEstimate.toFixed(2)}
            <ChevronDown className="ml-auto h-4 w-4 text-muted-foreground transition-transform duration-200 group-open:rotate-180" aria-hidden="true" />
          </summary>
          <div className="mt-3 space-y-4">
            <p className="text-muted-foreground">
              Comparing prices across {shopping.storeCount} favorite store{shopping.storeCount !== 1 ? "s" : ""}
            </p>
            {Object.entries(shopping.byStore).map(([storeName, storeItems]) => (
              <div key={storeName} className="space-y-1.5">
                <p className="font-semibold">
                  {storeName}{" "}
                  <span className="font-normal text-muted-foreground">
                    · {storeItems.length} item{storeItems.length !== 1 ? "s" : ""}
                  </span>
                </p>
                {storeItems.map((item) => (
                  <div key={item.ingredientId} className="flex items-center justify-between gap-3">
                    <span>
                      <span className="font-semibold">{item.amount}</span> {item.ingredientName}
                    </span>
                    {item.bestStore ? (
                      <span className="shrink-0 font-semibold text-leaf-ink tabular-nums">
                        ${item.bestStore.price.toFixed(2)}
                      </span>
                    ) : (
                      <span className="shrink-0 text-muted-foreground">no price</span>
                    )}
                  </div>
                ))}
              </div>
            ))}
          </div>
        </details>
      )}

      {/* Sort by store aisle or by the recipe each item is for */}
      {needToBuy.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-2 print:hidden">
          <div role="group" aria-label="Sort list" className="flex gap-1.5">
            <Button
              type="button"
              variant="outline"
              className={view === "aisle" ? "bg-brand-soft ring-1 ring-brand hover:bg-brand-soft" : ""}
              aria-pressed={view === "aisle"}
              onClick={() => changeView("aisle")}
            >
              By aisle
            </Button>
            <Button
              type="button"
              variant="outline"
              className={view === "recipe" ? "bg-brand-soft ring-1 ring-brand hover:bg-brand-soft" : ""}
              aria-pressed={view === "recipe"}
              onClick={() => changeView("recipe")}
            >
              By recipe
            </Button>
          </div>
          {view === "aisle" && (
            <Button
              type="button"
              variant="ghost"
              aria-pressed={editAisles}
              className={editAisles ? "bg-brand-soft" : ""}
              onClick={() => setEditAisles((v) => !v)}
            >
              <Tag />
              Edit aisles
            </Button>
          )}
        </div>
      )}

      {/* Items to buy */}
      {sections.map((section) => (
        <section key={section.key} className="space-y-3">
          <h2 className="font-heading text-xl">{section.title}</h2>
          <ul className="divide-y rounded-2xl border bg-card px-4">
            {section.rows.map(({ item, note }) => {
              const shown = formatIngredient(item.needed, item.unit.abbreviation, item.ingredient.name);
              return (
                <li key={item.id} className="flex items-center gap-2">
                  <label className="flex min-h-12 flex-1 cursor-pointer items-center gap-3 py-2">
                    <Checkbox
                      checked={item.checked}
                      onCheckedChange={(checked) => toggleItem(item.id, checked === true)}
                      className="size-6 rounded-md border-2 border-muted-foreground/60 data-checked:border-leaf data-checked:bg-leaf data-checked:text-white dark:data-checked:bg-leaf dark:data-checked:text-brand-foreground [&_svg]:size-4!"
                    />
                    <span
                      className={
                        item.checked
                          ? "text-muted-foreground line-through decoration-muted-foreground/70 transition-colors duration-200 ease-out"
                          : "transition-colors duration-200 ease-out"
                      }
                    >
                      <span className="font-bold">{shown.amount}</span> {shown.name}
                      {(item.inInventory > 0 || note) && (
                        <span className="block text-sm font-normal text-muted-foreground">
                          {item.inInventory > 0 && `have ${formatAmount(item.inInventory, item.unit.abbreviation)}`}
                          {item.inInventory > 0 && note && " · "}
                          {note}
                        </span>
                      )}
                    </span>
                  </label>
                  {view === "aisle" && editAisles && (
                    <DropdownMenu>
                      <DropdownMenuTrigger
                        aria-label={`Change aisle for ${shown.name}`}
                        title="Change aisle"
                        className={cn(
                          buttonVariants({ variant: "ghost", size: "icon-lg" }),
                          "shrink-0 text-muted-foreground print:hidden"
                        )}
                      >
                        <Tag />
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="end" className="w-40">
                        <DropdownMenuRadioGroup
                          value={item.ingredient.category ?? "Other"}
                          onValueChange={(v) => changeAisle(item.ingredientId, String(v))}
                        >
                          {INGREDIENT_CATEGORIES.map((category) => (
                            <DropdownMenuRadioItem key={category} value={category} closeOnClick>
                              {category}
                            </DropdownMenuRadioItem>
                          ))}
                        </DropdownMenuRadioGroup>
                      </DropdownMenuContent>
                    </DropdownMenu>
                  )}
                </li>
              );
            })}
          </ul>
        </section>
      ))}

      {/* Already have section */}
      {alreadyHave.length > 0 && (
        <details className="group rounded-2xl border bg-card px-4 py-3 text-sm">
          <summary className="flex cursor-pointer list-none items-center gap-2 font-semibold [&::-webkit-details-marker]:hidden">
            Already in your pantry ({alreadyHave.length})
            <ChevronDown className="ml-auto h-4 w-4 text-muted-foreground transition-transform duration-200 group-open:rotate-180" aria-hidden="true" />
          </summary>
          <ul className="mt-3 space-y-1.5">
            {alreadyHave.map((item) => (
              <li key={item.id} className="flex items-center gap-2.5 text-muted-foreground">
                <span className="flex size-5 shrink-0 items-center justify-center rounded-full bg-leaf-soft text-leaf-ink">
                  <Check className="size-3" strokeWidth={3.5} aria-hidden="true" />
                </span>
                <span>{formatIngredientLine(item.quantity, item.unit.abbreviation, item.ingredient.name)}</span>
              </li>
            ))}
          </ul>
        </details>
      )}
    </PageContainer>
  );
}
