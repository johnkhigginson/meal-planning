"use client";

import { Fragment, useState, useEffect, useCallback } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Command, CommandEmpty, CommandInput, CommandItem, CommandList } from "@/components/ui/command";
import { toast } from "sonner";
import { SLOT_LABELS, addMealToPlan, formatDate, getMonday, parseDate } from "@/lib/meal-plan";
import { ChevronLeft, ChevronRight, ChevronDown, Plus, X, ShoppingCart, Loader2, Move } from "lucide-react";
import { PageContainer } from "@/components/shared/PageContainer";
import { PageHeader } from "@/components/shared/PageHeader";
import { buttonVariants } from "@/components/ui/button-variants";
import { cn } from "@/lib/utils";
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

const ALL_MEAL_SLOTS = ["BREAKFAST", "LUNCH", "DINNER", "SNACK"] as const;
const DAY_LABELS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

interface MealPlanEntry {
  id: number;
  // Null for a free-text meal; `customName` holds its label instead.
  recipeId: number | null;
  customName: string | null;
  date: string;
  mealSlot: string;
  servings: number;
  recipe: { id: number; name: string; servings: number } | null;
}

function entryLabel(entry: MealPlanEntry): string {
  return entry.recipe?.name ?? entry.customName ?? "Meal";
}

// A recipe-backed meal links to its recipe. draggable={false} lets a drag that
// starts on the name move the meal instead of dragging the link's URL.
function EntryName({ entry }: { entry: MealPlanEntry }) {
  if (!entry.recipe) {
    return <span className="font-semibold text-muted-foreground">{entryLabel(entry)}</span>;
  }
  return (
    <Link
      href={`/recipes/${entry.recipe.id}`}
      draggable={false}
      className="font-semibold transition-colors duration-200 ease-out hover:text-primary hover:underline"
    >
      {entryLabel(entry)}
    </Link>
  );
}

interface MealPlan {
  id: number;
  weekStartDate: string;
  entries: MealPlanEntry[];
}

interface RecipeOption {
  id: number;
  name: string;
  servings: number;
}

function isToday(date: Date): boolean {
  const today = new Date();
  return (
    date.getDate() === today.getDate() &&
    date.getMonth() === today.getMonth() &&
    date.getFullYear() === today.getFullYear()
  );
}

export default function MealPlanPage() {
  const router = useRouter();
  // ?week=YYYY-MM-DD opens the week containing that day ("View meal plan" on a recipe).
  const searchParams = useSearchParams();
  const [currentMonday, setCurrentMonday] = useState(() =>
    getMonday(parseDate(searchParams.get("week") ?? "") ?? new Date())
  );
  const [plan, setPlan] = useState<MealPlan | null>(null);
  // First load shows a spinner; later loads (week change, edits) keep the old
  // plan on screen, dimmed.
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  // Phone day strip: null follows today (or Monday when today isn't in view).
  const [selectedDayIdx, setSelectedDayIdx] = useState<number | null>(null);
  const [generating, setGenerating] = useState(false);
  const [enabledSlots, setEnabledSlots] = useState<string[]>([...ALL_MEAL_SLOTS]);

  const [pickerOpen, setPickerOpen] = useState(false);
  const [pickerSlot, setPickerSlot] = useState<{ date: string; mealSlot: string } | null>(null);
  const [recipeSearch, setRecipeSearch] = useState("");
  const [recipeOptions, setRecipeOptions] = useState<RecipeOption[]>([]);
  const [selectedRecipe, setSelectedRecipe] = useState<RecipeOption | null>(null);
  const [servings, setServings] = useState(4);
  // "recipe" picks from the collection; "custom" is a free-text meal that
  // deliberately contributes nothing to grocery lists or the pantry.
  const [pickerMode, setPickerMode] = useState<"recipe" | "custom">("recipe");
  const [customName, setCustomName] = useState("");
  const [saving, setSaving] = useState(false);

  // Desktop drag and drop: the meal being dragged and the cell under it.
  const [draggingId, setDraggingId] = useState<number | null>(null);
  const [dropTarget, setDropTarget] = useState<string | null>(null);
  // Phone "Move" dialog: the meal and where it's headed.
  const [moving, setMoving] = useState<{ entry: MealPlanEntry; date: string; mealSlot: string } | null>(null);

  const weekDates = Array.from({ length: 7 }, (_, i) => {
    const d = new Date(currentMonday);
    d.setDate(d.getDate() + i);
    return d;
  });

  const todayIdx = weekDates.findIndex(isToday);
  const dayIdx = selectedDayIdx ?? (todayIdx >= 0 ? todayIdx : 0);

  const activeSlots = ALL_MEAL_SLOTS.filter((s) => enabledSlots.includes(s));

  useEffect(() => {
    fetch("/api/user/settings")
      .then((r) => r.json())
      .then((data) => {
        if (data?.enabledMealSlots) {
          setEnabledSlots(data.enabledMealSlots.split(",").filter(Boolean));
        }
      });
  }, []);

  const fetchPlan = useCallback(() => {
    return fetch("/api/meal-plans", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ weekStartDate: formatDate(currentMonday) }),
    })
      .then((res) => (res.ok ? res.json() : null))
      .then((data: MealPlan | null) => {
        if (data) setPlan(data);
        setLoading(false);
        setRefreshing(false);
      });
  }, [currentMonday]);

  useEffect(() => { fetchPlan(); }, [fetchPlan]);

  function loadPlan() {
    setRefreshing(true);
    fetchPlan();
  }

  function goToWeek(monday: Date) {
    setRefreshing(true);
    setSelectedDayIdx(null);
    setCurrentMonday(monday);
  }

  function shiftWeek(days: number) {
    const d = new Date(currentMonday);
    d.setDate(d.getDate() + days);
    goToWeek(d);
  }

  useEffect(() => {
    if (!pickerOpen) return;
    const timer = setTimeout(async () => {
      const params = recipeSearch ? `?q=${encodeURIComponent(recipeSearch)}` : "";
      const res = await fetch(`/api/recipes${params}`);
      if (res.ok) {
        const data = await res.json();
        setRecipeOptions(data.recipes.map((r: RecipeOption) => ({ id: r.id, name: r.name, servings: r.servings })));
      }
    }, 300);
    return () => clearTimeout(timer);
  }, [recipeSearch, pickerOpen]);

  function openPicker(date: string, mealSlot: string) {
    setPickerSlot({ date, mealSlot });
    setRecipeSearch("");
    setSelectedRecipe(null);
    setServings(4);
    setPickerMode("recipe");
    setCustomName("");
    setPickerOpen(true);
  }

  const canAdd = pickerMode === "recipe" ? !!selectedRecipe : !!customName.trim();

  async function addEntry() {
    if (!pickerSlot || !canAdd) return;
    setSaving(true);
    const ok = await addMealToPlan(
      pickerSlot.date,
      pickerSlot.mealSlot,
      pickerMode === "recipe"
        ? { recipeId: selectedRecipe!.id, servings }
        : { customName: customName.trim(), servings: 1 }
    );
    setSaving(false);
    if (!ok) {
      toast.error("Couldn't add that meal. Please try again.");
      return;
    }
    setPickerOpen(false);
    loadPlan();
  }

  async function removeEntry(entryId: number) {
    if (!plan) return;
    await fetch(`/api/meal-plans/${plan.id}/entries/${entryId}`, { method: "DELETE" });
    loadPlan();
  }

  async function moveEntry(entryId: number, date: string, mealSlot: string) {
    if (!plan) return;
    const entry = plan.entries.find((e) => e.id === entryId);
    if (!entry || (entry.date.split("T")[0] === date && entry.mealSlot === mealSlot)) return;
    // Move it on screen right away; reload from the server if the save fails.
    setPlan((prev) =>
      prev && {
        ...prev,
        entries: prev.entries.map((e) =>
          e.id === entryId ? { ...e, date: `${date}T00:00:00.000Z`, mealSlot } : e
        ),
      }
    );
    const res = await fetch(`/api/meal-plans/${plan.id}/entries/${entryId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ date, mealSlot }),
    });
    if (!res.ok) loadPlan();
  }

  function confirmMove() {
    if (!moving) return;
    moveEntry(moving.entry.id, moving.date, moving.mealSlot);
    setMoving(null);
  }

  async function generateGroceryList() {
    if (!plan) return;
    setGenerating(true);
    const res = await fetch(`/api/meal-plans/${plan.id}/grocery-list`, { method: "POST" });
    if (res.ok) {
      const data = await res.json();
      router.push(`/grocery-list?id=${data.groceryListId}`);
    }
    setGenerating(false);
  }

  function getEntries(date: Date, slot: string): MealPlanEntry[] {
    if (!plan) return [];
    const dateStr = formatDate(date);
    return plan.entries.filter((e) => e.date.split("T")[0] === dateStr && e.mealSlot === slot);
  }

  function toggleSlot(slot: string) {
    const updated = enabledSlots.includes(slot) ? enabledSlots.filter((x) => x !== slot) : [...enabledSlots, slot];
    if (updated.length === 0) return;
    setEnabledSlots(updated);
    fetch("/api/user/settings", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ enabledMealSlots: updated.join(",") }) });
  }

  return (
    <PageContainer>
      <PageHeader
        title="Meal plan"
        description={`${currentMonday.toLocaleDateString("en-US", { month: "long", day: "numeric" })} - ${weekDates[6].toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" })}`}
        actions={
          // Only recipe-backed meals produce groceries, so a plan of free-text
          // meals alone has nothing to generate.
          <Button
            size="lg"
            onClick={generateGroceryList}
            disabled={generating || !plan?.entries.some((e) => e.recipeId)}
          >
            {generating ? <Loader2 className="animate-spin" /> : <ShoppingCart />}
            Make grocery list
          </Button>
        }
      />

      {/* Controls */}
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-1.5">
          <Button variant="outline" size="icon-lg" aria-label="Previous week" onClick={() => shiftWeek(-7)}>
            <ChevronLeft />
          </Button>
          <Button variant="ghost" size="lg" onClick={() => goToWeek(getMonday(new Date()))}>This week</Button>
          <Button variant="outline" size="icon-lg" aria-label="Next week" onClick={() => shiftWeek(7)}>
            <ChevronRight />
          </Button>
        </div>
        <DropdownMenu>
          <DropdownMenuTrigger className={buttonVariants({ variant: "outline", size: "lg" })}>
            Meals: {enabledSlots.length}
            <ChevronDown />
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-48">
            {ALL_MEAL_SLOTS.map((slot) => (
              <DropdownMenuCheckboxItem
                key={slot}
                checked={enabledSlots.includes(slot)}
                onCheckedChange={() => toggleSlot(slot)}
                className="py-2"
              >
                {SLOT_LABELS[slot]}
              </DropdownMenuCheckboxItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
      </div>

      {/* Calendar Grid */}
      {loading ? (
        <div className="flex items-center justify-center gap-2 rounded-2xl border bg-card py-20 text-muted-foreground">
          <Loader2 className="h-4 w-4 animate-spin" />
          Loading...
        </div>
      ) : (
        <div aria-busy={refreshing} className={cn("space-y-4 transition-opacity", refreshing && "opacity-60")}>
          {plan && plan.entries.length === 0 && (
            <p className="text-sm text-muted-foreground">Tap any day to add a meal.</p>
          )}

          {/* Desktop grid, from 1024px. Below that the side rail leaves too
              little width for seven columns, so tablets get the day cards. */}
          <div className="hidden rounded-2xl border bg-card p-5 lg:block">
            <div className="grid gap-2" style={{ gridTemplateColumns: `auto repeat(7, minmax(0, 1fr))` }}>
              <div />
              {weekDates.map((date, i) => (
                <div
                  key={i}
                  aria-current={isToday(date) ? "date" : undefined}
                  className={`rounded-2xl px-3 py-2 text-center ${isToday(date) ? "bg-brand text-brand-foreground" : ""}`}
                >
                  <div className={`text-sm font-semibold ${isToday(date) ? "" : "text-muted-foreground"}`}>{DAY_LABELS[i]}</div>
                  <div className="font-heading text-xl leading-tight tabular-nums">{date.getDate()}</div>
                </div>
              ))}
              {activeSlots.map((slot) => (
                <Fragment key={slot}>
                  <div className="flex items-start pt-3 text-sm font-semibold text-muted-foreground">
                    {SLOT_LABELS[slot]}
                  </div>
                  {weekDates.map((date, dayIdx) => {
                    const entries = getEntries(date, slot);
                    const dateStr = formatDate(date);
                    const cellKey = `${dateStr}|${slot}`;
                    const cellTint =
                      dropTarget === cellKey
                        ? "bg-brand-soft ring-2 ring-inset ring-primary/50"
                        : entries.length > 0
                          ? isToday(date)
                            ? "bg-muted ring-2 ring-inset ring-brand"
                            : "bg-muted"
                          : isToday(date)
                            ? "border-[1.5px] border-dashed border-brand"
                            : "border-[1.5px] border-dashed border-input";
                    return (
                      <div
                        key={`${slot}-${dayIdx}`}
                        className={`group/cell flex min-h-[90px] flex-col gap-1 rounded-2xl p-1.5 transition-colors duration-200 ease-out ${cellTint}`}
                        onDragOver={(e) => {
                          if (draggingId == null) return;
                          e.preventDefault();
                          e.dataTransfer.dropEffect = "move";
                          setDropTarget(cellKey);
                        }}
                        onDrop={(e) => {
                          e.preventDefault();
                          const id = draggingId;
                          setDraggingId(null);
                          setDropTarget(null);
                          if (id != null) moveEntry(id, dateStr, slot);
                        }}
                      >
                        {entries.map((entry) => (
                          <div
                            key={entry.id}
                            draggable
                            onDragStart={(e) => {
                              e.dataTransfer.setData("text/plain", String(entry.id));
                              e.dataTransfer.effectAllowed = "move";
                              setDraggingId(entry.id);
                            }}
                            onDragEnd={() => {
                              setDraggingId(null);
                              setDropTarget(null);
                            }}
                            className={`relative flex cursor-grab items-start justify-between gap-1 rounded-xl px-2 py-1.5 text-sm leading-snug font-semibold transition-colors duration-200 ease-out active:cursor-grabbing ${
                              entry.recipe
                                ? "border border-border bg-card hover:border-input"
                                : "border border-dashed border-input bg-transparent hover:bg-card"
                            } ${draggingId === entry.id ? "opacity-40" : ""}`}
                            title={entry.recipe ? "Drag to move" : "Added by name, not included in the grocery list. Drag to move."}
                          >
                            <span className="line-clamp-2 min-w-0"><EntryName entry={entry} /></span>
                            {/* Shown on hover, and always on touch screens (a
                                tablet gets this grid but can't hover or
                                reliably drag). */}
                            <div className="absolute right-1 top-1 flex rounded-full bg-card/95 opacity-0 shadow-sm transition-opacity duration-200 ease-out group-hover/cell:opacity-100 focus-within:opacity-100 [@media(hover:none)]:static [@media(hover:none)]:mt-0.5 [@media(hover:none)]:shrink-0 [@media(hover:none)]:bg-transparent [@media(hover:none)]:opacity-100 [@media(hover:none)]:shadow-none">
                              <button
                                onClick={() => setMoving({ entry, date: dateStr, mealSlot: slot })}
                                aria-label={`Move ${entryLabel(entry)}`}
                                className="flex size-7 items-center justify-center rounded-full text-muted-foreground hover:text-foreground"
                              >
                                <Move className="h-3.5 w-3.5" />
                              </button>
                              <button
                                onClick={() => removeEntry(entry.id)}
                                aria-label={`Remove ${entryLabel(entry)}`}
                                className="flex size-7 items-center justify-center rounded-full text-muted-foreground hover:text-destructive"
                              >
                                <X className="h-3.5 w-3.5" />
                              </button>
                            </div>
                          </div>
                        ))}
                        {/* An empty cell is one big button, so a click anywhere
                            in it (or Enter/Space when focused) adds a meal. */}
                        <button
                          type="button"
                          onClick={() => openPicker(dateStr, slot)}
                          aria-label={`Add ${SLOT_LABELS[slot].toLowerCase()} on ${DAY_LABELS[dayIdx]} ${date.getDate()}`}
                          className={`flex w-full items-center justify-center rounded-xl p-1.5 text-muted-foreground opacity-0 transition-[opacity,background-color,color] duration-200 ease-out group-hover/cell:opacity-100 hover:bg-card hover:text-foreground focus-visible:opacity-100 focus-visible:outline-2 focus-visible:outline-ring [@media(hover:none)]:opacity-100 ${
                            entries.length === 0 ? "-m-1.5 flex-1 cursor-pointer rounded-2xl" : "mt-auto"
                          }`}
                        >
                          <Plus className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    );
                  })}
                </Fragment>
              ))}
            </div>
          </div>

          {/* Mobile: a day strip, with the chosen day's meals below. */}
          <div className="space-y-4 lg:hidden">
            <div className="flex gap-1 overflow-x-auto pb-1 [scrollbar-width:none]" role="group" aria-label="Day of the week">
              {weekDates.map((date, i) => (
                <button
                  key={i}
                  type="button"
                  aria-pressed={dayIdx === i}
                  aria-current={isToday(date) ? "date" : undefined}
                  onClick={() => setSelectedDayIdx(i)}
                  className={cn(
                    "flex h-14 min-w-12 flex-1 flex-col items-center justify-center rounded-xl border text-sm transition-colors focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-ring",
                    dayIdx === i ? "bg-brand-soft ring-1 ring-brand" : "bg-card hover:bg-muted"
                  )}
                >
                  <span className="text-xs font-semibold text-muted-foreground">{DAY_LABELS[i].charAt(0)}</span>
                  <span className="font-semibold tabular-nums">{date.getDate()}</span>
                </button>
              ))}
            </div>
            <h2 className="font-heading text-xl">
              {weekDates[dayIdx].toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric" })}
            </h2>
            <div className="space-y-3">
              {activeSlots.map((slot) => {
                const date = weekDates[dayIdx];
                const entries = getEntries(date, slot);
                return (
                  <div key={slot} className="space-y-1.5 rounded-2xl border bg-card p-3">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-sm font-semibold text-muted-foreground">{SLOT_LABELS[slot]}</span>
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => openPicker(formatDate(date), slot)}
                        aria-label={`Add ${SLOT_LABELS[slot].toLowerCase()} on ${DAY_LABELS[dayIdx]} ${date.getDate()}`}
                      >
                        <Plus />
                        Add
                      </Button>
                    </div>
                    {entries.map((entry) => (
                      <div
                        key={entry.id}
                        className={`flex min-h-11 items-center justify-between gap-2 rounded-xl px-3 py-1.5 text-sm font-semibold ${
                          entry.recipe ? "border border-border bg-card" : "border border-dashed border-input"
                        }`}
                      >
                        <EntryName entry={entry} />
                        <div className="flex shrink-0 items-center">
                          <Button
                            variant="ghost"
                            size="icon-lg"
                            onClick={() =>
                              setMoving({ entry, date: entry.date.split("T")[0], mealSlot: entry.mealSlot })
                            }
                            aria-label={`Move ${entryLabel(entry)}`}
                            className="text-muted-foreground"
                          >
                            <Move />
                          </Button>
                          <Button
                            variant="ghost"
                            size="icon-lg"
                            onClick={() => removeEntry(entry.id)}
                            aria-label={`Remove ${entryLabel(entry)}`}
                            className="text-muted-foreground hover:text-destructive"
                          >
                            <X />
                          </Button>
                        </div>
                      </div>
                    ))}
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* Recipe Picker */}
      <Dialog open={pickerOpen} onOpenChange={setPickerOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Add to plan</DialogTitle>
            {pickerSlot && (
              <DialogDescription>
                {SLOT_LABELS[pickerSlot.mealSlot]} on{" "}
                {parseDate(pickerSlot.date)?.toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric" })}
              </DialogDescription>
            )}
          </DialogHeader>
          <div className="space-y-4">
            {pickerMode === "recipe" ? (
              <>
                {/* The server does the searching, so cmdk's own filter is off.
                    Arrow keys move through results; Enter picks one. */}
                <Command shouldFilter={false} label="Recipes" className="rounded-2xl! border">
                  <CommandInput
                    value={recipeSearch}
                    onValueChange={setRecipeSearch}
                    placeholder="Search recipes..."
                    aria-label="Search recipes"
                    autoFocus
                  />
                  <CommandList className="max-h-48">
                    <CommandEmpty className="text-muted-foreground">No recipes found</CommandEmpty>
                    {recipeOptions.map((recipe) => (
                      <CommandItem
                        key={recipe.id}
                        value={String(recipe.id)}
                        data-checked={selectedRecipe?.id === recipe.id}
                        aria-checked={selectedRecipe?.id === recipe.id}
                        className="cursor-pointer py-2.5"
                        onSelect={() => { setSelectedRecipe(recipe); setServings(recipe.servings); }}
                      >
                        {recipe.name}
                      </CommandItem>
                    ))}
                  </CommandList>
                </Command>
                <Button type="button" variant="link" className="h-auto p-0" onClick={() => setPickerMode("custom")}>
                  Or just type a meal name
                </Button>
                {selectedRecipe && (
                  <div className="space-y-2">
                    <Label htmlFor="servings">Servings</Label>
                    <Input id="servings" type="number" min={1} value={servings} onChange={(e) => setServings(parseInt(e.target.value, 10) || 1)} className="w-24" />
                  </div>
                )}
              </>
            ) : (
              <div className="space-y-2">
                <Label htmlFor="custom-meal">Meal</Label>
                <Input
                  id="custom-meal"
                  value={customName}
                  maxLength={200}
                  autoFocus
                  placeholder="Leftovers, Takeout, Dinner at Mom's…"
                  onChange={(e) => setCustomName(e.target.value)}
                  onKeyDown={(e) => { if (e.key === "Enter" && canAdd) { e.preventDefault(); addEntry(); } }}
                />
                <p className="text-sm text-muted-foreground">
                  Meals added by name don&apos;t add anything to your grocery list.
                </p>
                <Button type="button" variant="link" className="h-auto p-0" onClick={() => setPickerMode("recipe")}>
                  Pick a recipe instead
                </Button>
              </div>
            )}
          </div>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setPickerOpen(false)}>Cancel</Button>
            <Button onClick={addEntry} disabled={!canAdd || saving}>
              {saving && <Loader2 className="h-4 w-4 animate-spin" />}
              Add to plan
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Move a meal without dragging (phones and touch tablets) */}
      <Dialog open={moving != null} onOpenChange={(open) => { if (!open) setMoving(null); }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Move {moving ? entryLabel(moving.entry) : "meal"}</DialogTitle>
          </DialogHeader>
          {moving && (
            <div className="space-y-4">
              <div className="space-y-2">
                <Label>Day</Label>
                <div className="flex gap-1 overflow-x-auto pb-1 [scrollbar-width:none]">
                  {weekDates.map((date, i) => {
                    const dateStr = formatDate(date);
                    return (
                      <Button
                        key={dateStr}
                        type="button"
                        size="sm"
                        variant="outline"
                        aria-pressed={moving.date === dateStr}
                        className={cn("h-auto min-h-11 min-w-14 flex-col gap-0 rounded-2xl px-0 py-1.5", moving.date === dateStr && "bg-brand-soft ring-1 ring-brand hover:bg-brand-soft")}
                        onClick={() => setMoving({ ...moving, date: dateStr })}
                      >
                        <span className="text-xs font-semibold">{DAY_LABELS[i]}</span>
                        <span>{date.getDate()}</span>
                      </Button>
                    );
                  })}
                </div>
              </div>
              <div className="space-y-2">
                <Label>Meal</Label>
                <div className="flex flex-wrap gap-1.5">
                  {activeSlots.map((slot) => (
                    <Button
                      key={slot}
                      type="button"
                      size="sm"
                      variant="outline"
                      aria-pressed={moving.mealSlot === slot}
                      className={moving.mealSlot === slot ? "bg-brand-soft ring-1 ring-brand hover:bg-brand-soft" : ""}
                      onClick={() => setMoving({ ...moving, mealSlot: slot })}
                    >
                      {SLOT_LABELS[slot]}
                    </Button>
                  ))}
                </div>
              </div>
            </div>
          )}
          <DialogFooter>
            <Button variant="ghost" onClick={() => setMoving(null)}>Cancel</Button>
            <Button
              onClick={confirmMove}
              disabled={!moving || (moving.entry.date.split("T")[0] === moving.date && moving.entry.mealSlot === moving.mealSlot)}
            >
              Move
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </PageContainer>
  );
}
