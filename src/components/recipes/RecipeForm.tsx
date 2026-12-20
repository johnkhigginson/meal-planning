"use client";

import { useState, useEffect, useRef } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { IngredientInput, type RecipeIngredientRow } from "./IngredientInput";
import Link from "next/link";
import { Plus, Loader2, Globe, Upload, Camera, X, PenLine } from "lucide-react";
import { useSession } from "next-auth/react";
import { trackEvent } from "@/lib/analytics";
import { cn } from "@/lib/utils";

interface Unit {
  id: number;
  name: string;
  abbreviation: string;
  unitType: string;
}

interface Tag {
  id: number;
  name: string;
  householdId: number | null;
}

interface Member {
  id: number;
  name: string;
}

interface RecipeFormData {
  name: string;
  description: string;
  instructions: string;
  servings: number;
  prepTimeMinutes: number | null;
  cookTimeMinutes: number | null;
  sourceType: string;
  sourceUrl: string;
  sourceBookTitle: string;
  sourceBookPage: string;
  authorId: number | null;
  // Free-text credit for someone without an account; only used when authorId is null.
  authorName: string;
  imageUrl: string;
  isFavorite: boolean;
  ingredients: RecipeIngredientRow[];
  tagIds: number[];
}

interface RecipeFormProps {
  initialData?: RecipeFormData;
  recipeId?: number;
  // When set, a newly-created recipe is added to this cookbook (collaborator
  // contribution). The recipe is created in the cookbook's household.
  bookId?: number;
  // Which "start" tile to open on (new recipes only), from ?start= on the page.
  initialStart?: "link" | "photo";
}

let ingredientKeyCounter = 0;

// A name that starts with an amount, like "2 cups flour" or "½ tsp salt".
const LEADING_AMOUNT = /^\s*[\d¼½¾⅓⅔⅛⅜⅝⅞]/;

interface ParsedLine {
  ingredientId: number;
  quantity: number;
  unitId: number;
  notes: string | null;
}

function newIngredientRow(section = ""): RecipeIngredientRow {
  return {
    key: `ing-${++ingredientKeyCounter}-${Date.now()}`,
    ingredientId: 0,
    ingredientName: "",
    quantity: 0,
    unitId: 0,
    notes: "",
    optional: false,
    section,
  };
}

// Consecutive rows that share a section name make up one group in the editor.
// The form's own list stays flat, so nothing about ordering or sortOrder changes.
interface EditorIngredientGroup {
  section: string;
  rows: { row: RecipeIngredientRow; index: number }[];
}

function buildIngredientGroups(rows: RecipeIngredientRow[]): EditorIngredientGroup[] {
  const groups: EditorIngredientGroup[] = [];
  rows.forEach((row, index) => {
    const last = groups[groups.length - 1];
    if (last && last.section === row.section) {
      last.rows.push({ row, index });
    } else {
      groups.push({ section: row.section, rows: [{ row, index }] });
    }
  });
  return groups;
}

// Rename one group. Its rows join any other rows already under that name, so a
// heading never shows twice, and a blank name folds them into the main list
// (which leads the recipe).
export function renameIngredientGroup(
  rows: RecipeIngredientRow[],
  groupIndex: number,
  name: string
): RecipeIngredientRow[] {
  const section = name.trim();
  const group = buildIngredientGroups(rows)[groupIndex];
  const moving = new Set(group.rows.map((r) => r.index));
  const renamed = group.rows.map(({ row }) => ({ ...row, section }));
  const rest = rows.filter((_, i) => !moving.has(i));
  const lastSame = rest.reduce((found, row, i) => (row.section === section ? i : found), -1);
  const at = lastSame >= 0 ? lastSame + 1 : section === "" ? 0 : group.rows[0].index;
  return [...rest.slice(0, at), ...renamed, ...rest.slice(at)];
}

// A placeholder the cook renames. A blank name would merge straight back into
// the ungrouped list, so a new group needs one.
function nextSectionName(rows: RecipeIngredientRow[]): string {
  const taken = new Set(
    rows.map((row) => row.section.trim().toLowerCase()).filter(Boolean)
  );
  if (!taken.has("new section")) return "New section";
  let n = 2;
  while (taken.has(`new section ${n}`)) n++;
  return `New section ${n}`;
}

// Edits a section heading locally and applies it on blur or Enter. Applying it
// on every keystroke merged groups mid-edit: backspacing "Filling" to empty
// folded it into the main list before the new name was typed.
function SectionNameInput({ value, onCommit }: { value: string; onCommit: (name: string) => void }) {
  const [draft, setDraft] = useState(value);
  return (
    <Input
      value={draft}
      maxLength={100}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={() => {
        if (draft !== value) onCommit(draft);
      }}
      onKeyDown={(e) => {
        if (e.key === "Enter") {
          e.preventDefault();
          e.currentTarget.blur();
        }
      }}
      placeholder="Section name (e.g. For the filling)"
      aria-label="Ingredient section name"
      className="h-8 max-w-sm text-sm font-medium"
    />
  );
}

export function RecipeForm({ initialData, recipeId, bookId, initialStart }: RecipeFormProps) {
  const router = useRouter();
  const { data: session } = useSession();
  const myHouseholdId = session?.user
    ? (session.user as { householdId?: string }).householdId ?? null
    : null;
  // Two inputs, never one with a toggled attribute: the library picker has no
  // capture attribute, and only the camera input asks for the rear camera.
  const fileInputRef = useRef<HTMLInputElement>(null);
  const cameraInputRef = useRef<HTMLInputElement>(null);
  const photoUploadRef = useRef<HTMLInputElement>(null);
  const [saving, setSaving] = useState(false);
  const [scraping, setScraping] = useState(false);
  const [uploadingPhoto, setUploadingPhoto] = useState(false);
  const [parsingPhoto, setParsingPhoto] = useState(false);
  const [importError, setImportError] = useState<string | null>(null);
  // A failed URL import, with the server's reason code, shown with ways to
  // add the recipe anyway.
  const [urlImportError, setUrlImportError] = useState<{ message: string; code: string } | null>(null);
  const [pastedIngredients, setPastedIngredients] = useState("");
  const sourceUrlRef = useRef<HTMLInputElement>(null);
  // UI only: which way a new recipe is being started.
  const [startMode, setStartMode] = useState<"link" | "photo" | "type">(initialStart ?? "type");
  const [saveError, setSaveError] = useState<string | null>(null);
  const [units, setUnits] = useState<Unit[]>([]);
  const [allTags, setAllTags] = useState<Tag[]>([]);
  const [members, setMembers] = useState<Member[]>([]);
  const [newTagName, setNewTagName] = useState("");
  // Free-text author names already used in the household, and the name being
  // typed while adding a new one (null when not adding).
  const [authorNames, setAuthorNames] = useState<string[]>([]);
  const [newAuthor, setNewAuthor] = useState<string | null>(null);
  // Raw ingredient strings from scrape/photo that haven't been matched to DB ingredients yet
  const [rawIngredients, setRawIngredients] = useState<string[]>([]);

  const [form, setForm] = useState<RecipeFormData>(
    initialData || {
      name: "",
      description: "",
      instructions: "",
      servings: 4,
      prepTimeMinutes: null,
      cookTimeMinutes: null,
      sourceType: initialStart === "link" ? "WEBSITE" : "PERSONAL",
      sourceUrl: "",
      sourceBookTitle: "",
      sourceBookPage: "",
      authorId: null,
      authorName: "",
      imageUrl: "",
      isFavorite: false,
      ingredients: [newIngredientRow()],
      tagIds: [],
    }
  );

  useEffect(() => {
    fetch("/api/units").then((r) => r.json()).then(setUnits);
    fetch("/api/tags").then((r) => r.json()).then(setAllTags);
    // For an existing recipe, the eligible authors are its household members
    // plus collaborators on any cookbook it's in; for a new recipe, household
    // members (or the target cookbook's people when contributing to one).
    const authorsUrl = recipeId
      ? `/api/recipes/${recipeId}/authors`
      : bookId
        ? `/api/books/${bookId}/authors`
        : "/api/household/members";
    fetch(authorsUrl)
      .then((r) => r.json())
      .then((d) => setMembers(Array.isArray(d) ? d : []))
      .catch(() => {});
    fetch("/api/recipes/author-names")
      .then((r) => (r.ok ? r.json() : []))
      .then((d) => setAuthorNames(Array.isArray(d) ? d : []))
      .catch(() => {});
  }, [recipeId, bookId]);

  function updateForm<K extends keyof RecipeFormData>(
    key: K,
    value: RecipeFormData[K]
  ) {
    setForm((prev) => ({ ...prev, [key]: value }));
  }

  async function handlePhotoFileUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadingPhoto(true);
    setImportError(null);
    try {
      const fd = new FormData();
      fd.append("file", file);
      const res = await fetch("/api/images", { method: "POST", body: fd });
      const data = await res.json();
      if (res.ok && data.url) {
        updateForm("imageUrl", data.url);
      } else {
        setImportError(data.error || "Failed to upload photo");
      }
    } catch {
      setImportError("Failed to upload photo");
    } finally {
      setUploadingPhoto(false);
      if (photoUploadRef.current) photoUploadRef.current.value = "";
    }
  }

  function updateIngredient(index: number, row: RecipeIngredientRow) {
    const updated = [...form.ingredients];
    updated[index] = row;
    updateForm("ingredients", updated);
  }

  function removeIngredient(index: number) {
    if (form.ingredients.length <= 1) return;
    updateForm(
      "ingredients",
      form.ingredients.filter((_, i) => i !== index)
    );
  }

  const ingredientGroups = buildIngredientGroups(form.ingredients);

  function commitSectionName(groupIndex: number, name: string) {
    updateForm("ingredients", renameIngredientGroup(form.ingredients, groupIndex, name));
  }

  // Slot the new row in after the last row of its section so a section's
  // ingredients stay together in the saved order.
  function addIngredient(section: string) {
    const rows = [...form.ingredients];
    const lastOfSection = rows.reduce(
      (found, row, i) => (row.section === section ? i : found),
      -1
    );
    const row = newIngredientRow(section);
    if (lastOfSection === -1) rows.push(row);
    else rows.splice(lastOfSection + 1, 0, row);
    updateForm("ingredients", rows);
  }

  function addSection() {
    updateForm("ingredients", [
      ...form.ingredients,
      newIngredientRow(nextSectionName(form.ingredients)),
    ]);
  }

  // The author picker's values: "none", "user:<id>", "name:<text>", or "new".
  const authorValue =
    form.authorId != null
      ? `user:${form.authorId}`
      : form.authorName
        ? `name:${form.authorName}`
        : "none";
  const nameOptions =
    form.authorName && !authorNames.includes(form.authorName)
      ? [...authorNames, form.authorName].sort((a, b) => a.localeCompare(b))
      : authorNames;

  function chooseAuthor(value: string) {
    if (value === "new") {
      setNewAuthor("");
    } else if (value.startsWith("user:")) {
      setForm((prev) => ({ ...prev, authorId: parseInt(value.slice(5), 10), authorName: "" }));
    } else if (value.startsWith("name:")) {
      setForm((prev) => ({ ...prev, authorId: null, authorName: value.slice(5) }));
    } else {
      setForm((prev) => ({ ...prev, authorId: null, authorName: "" }));
    }
  }

  // Match an existing member or saved name case-insensitively before adding a
  // new one, so "grandma jean" doesn't become a second Grandma Jean.
  function resolveTypedAuthor(name: string): { authorId: number | null; authorName: string } {
    const member = members.find((m) => m.name.toLowerCase() === name.toLowerCase());
    if (member) return { authorId: member.id, authorName: "" };
    const saved = authorNames.find((n) => n.toLowerCase() === name.toLowerCase());
    return { authorId: null, authorName: saved ?? name };
  }

  function addAuthor() {
    const name = newAuthor?.trim();
    if (!name) return;
    const author = resolveTypedAuthor(name);
    setForm((prev) => ({ ...prev, ...author }));
    // Keep a new name in the list even after picking someone else.
    if (author.authorName && !authorNames.includes(author.authorName)) {
      setAuthorNames((prev) => [...prev, author.authorName].sort((a, b) => a.localeCompare(b)));
    }
    setNewAuthor(null);
  }

  function toggleTag(tagId: number) {
    updateForm(
      "tagIds",
      form.tagIds.includes(tagId)
        ? form.tagIds.filter((id) => id !== tagId)
        : [...form.tagIds, tagId]
    );
  }

  async function createTag() {
    if (!newTagName.trim()) return;
    // Scope the new category to the recipe's household: the target cookbook when
    // contributing as a collaborator, or the recipe being edited.
    const res = await fetch("/api/tags", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: newTagName.trim(), bookId, recipeId }),
    });
    if (res.ok) {
      const tag = await res.json();
      setAllTags((prev) =>
        prev.some((t) => t.id === tag.id)
          ? prev
          : [...prev, tag].sort((a, b) => a.name.localeCompare(b.name))
      );
      if (!form.tagIds.includes(tag.id)) updateForm("tagIds", [...form.tagIds, tag.id]);
      setNewTagName("");
    }
  }

  // A custom category owned by my household can be deleted. Standard categories
  // (householdId null) and other households' categories cannot.
  function canDeleteTag(tag: Tag) {
    return tag.householdId != null && myHouseholdId != null && String(tag.householdId) === myHouseholdId;
  }

  async function deleteTag(tag: Tag) {
    if (!confirm(`Delete the category “${tag.name}”? It will be removed from all your recipes.`)) return;
    const res = await fetch(`/api/tags/${tag.id}`, { method: "DELETE" });
    if (res.ok) {
      setAllTags((prev) => prev.filter((t) => t.id !== tag.id));
      if (form.tagIds.includes(tag.id)) updateForm("tagIds", form.tagIds.filter((id) => id !== tag.id));
    }
  }

  // Apply scraped/parsed data to the form
  async function applyImportedData(data: {
    name?: string;
    description?: string;
    instructions?: string;
    servings?: number | null;
    prepTimeMinutes?: number | null;
    cookTimeMinutes?: number | null;
    ingredients?: (string | { text: string; section?: string | null })[];
    imageUrl?: string | null;
  }) {
    setForm((prev) => ({
      ...prev,
      name: data.name || prev.name,
      description: data.description || prev.description,
      instructions: data.instructions || prev.instructions,
      servings: data.servings || prev.servings,
      prepTimeMinutes: data.prepTimeMinutes ?? prev.prepTimeMinutes,
      cookTimeMinutes: data.cookTimeMinutes ?? prev.cookTimeMinutes,
      imageUrl: data.imageUrl || prev.imageUrl,
    }));

    // Auto-parse ingredient strings into structured rows
    if (data.ingredients && data.ingredients.length > 0) {
      const rawLines = data.ingredients.map((i) => (typeof i === "string" ? i : i.text));
      try {
        const parseRes = await fetch("/api/ingredients/parse", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ ingredients: data.ingredients }),
        });
        const parsed = parseRes.ok ? await parseRes.json() : null;
        if (Array.isArray(parsed) && parsed.length > 0) {
          const rows: RecipeIngredientRow[] = parsed.map(
            (p: { ingredientId: number; ingredientName: string; quantity: number; unitId: number; notes: string; optional: boolean; section: string | null }, idx: number) => ({
              key: `parsed-${p.ingredientId}-${idx}`,
              ingredientId: p.ingredientId,
              ingredientName: p.ingredientName,
              quantity: p.quantity,
              unitId: p.unitId,
              notes: p.notes,
              optional: p.optional,
              section: p.section ?? "",
            })
          );
          updateForm("ingredients", rows);
        } else {
          // Parsing failed (rate limit, server error): keep the lines visible
          // instead of losing them.
          setRawIngredients(rawLines);
        }
      } catch {
        setRawIngredients(rawLines);
      }
    }
  }

  async function handleScrapeUrl() {
    if (!form.sourceUrl) return;
    setScraping(true);
    setImportError(null);
    setUrlImportError(null);

    try {
      const res = await fetch("/api/recipes/scrape", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ url: form.sourceUrl }),
      });

      if (!res.ok) {
        const err = await res.json().catch(() => null);
        const code = typeof err?.code === "string" ? err.code : "FETCH_FAILED";
        setUrlImportError({ message: err?.error || "We couldn't import that page.", code });
        trackEvent("recipe_url_import_failed", { code });
        return;
      }

      const data = await res.json();
      applyImportedData(data);
      trackEvent("recipe_url_import");
    } catch {
      setUrlImportError({
        message: "We couldn't reach the server. Check your connection and try again.",
        code: "FETCH_FAILED",
      });
    } finally {
      setScraping(false);
    }
  }

  // Fallbacks offered when a URL import fails.
  function addPastedIngredients() {
    const lines = pastedIngredients
      .split("\n")
      .map((line) => line.trim())
      .filter(Boolean);
    if (lines.length === 0) return;
    applyImportedData({ ingredients: lines });
    setPastedIngredients("");
  }

  function importScreenshot() {
    // A screenshot comes from the photo library, not the camera.
    fileInputRef.current?.click();
  }

  function tryAnotherUrl() {
    setUrlImportError(null);
    sourceUrlRef.current?.focus();
    sourceUrlRef.current?.select();
  }

  async function handlePhotoUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setParsingPhoto(true);
    setImportError(null);

    try {
      const formData = new FormData();
      formData.append("photo", file);

      const res = await fetch("/api/recipes/parse-photo", {
        method: "POST",
        body: formData,
      });

      if (!res.ok) {
        const err = await res.json().catch(() => null);
        setImportError(
          typeof err?.error === "string" && err.error
            ? err.error
            : "Photo reading is unavailable right now. Please try again later or enter the recipe by hand."
        );
        return;
      }

      const data = await res.json();
      applyImportedData(data);
      setUrlImportError(null);
    } catch {
      setImportError("We couldn't reach the server. Check your connection and try again.");
    } finally {
      setParsingPhoto(false);
      // Reset file input
      if (fileInputRef.current) fileInputRef.current.value = "";
      if (cameraInputRef.current) cameraInputRef.current.value = "";
    }
  }

  // Turn every named row into one the API accepts. A name typed without picking
  // a suggestion is matched or created by name (the endpoint upserts), and a
  // blank quantity or unit gets the same defaults the import parser uses: no
  // amount (0), and the ingredient's default unit or "each". Rows with no name
  // are dropped.
  async function resolveIngredientRows(): Promise<RecipeIngredientRow[]> {
    const named = form.ingredients.filter(
      (ing) => ing.ingredientId > 0 || ing.ingredientName.trim()
    );

    // A whole line typed into the name box ("2 cups flour") goes through the
    // import parser, so it saves as 2 cups of flour instead of creating a new
    // ingredient called "2 cups flour".
    const lines = named.filter(
      (ing) => ing.ingredientId === 0 && LEADING_AMOUNT.test(ing.ingredientName)
    );
    const parsedLines = new Map<string, ParsedLine>();
    if (lines.length > 0) {
      const res = await fetch("/api/ingredients/parse", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ingredients: lines.map((ing) => ing.ingredientName.trim()) }),
      });
      if (!res.ok) throw new Error("Couldn't read the ingredient amounts. Try saving again.");
      const parsed: ParsedLine[] = await res.json();
      // The parser skips a line with no ingredient in it, so results only line
      // up with the input when the counts match. Otherwise save them as names.
      if (Array.isArray(parsed) && parsed.length === lines.length) {
        lines.forEach((ing, i) => parsedLines.set(ing.key, parsed[i]));
      }
    }

    const unmatched = [
      ...new Map(
        named
          .filter((ing) => ing.ingredientId === 0 && !parsedLines.has(ing.key))
          .map((ing) => [ing.ingredientName.trim().toLowerCase(), ing.ingredientName.trim()])
      ).values(),
    ];
    const created = new Map<string, { id: number; defaultUnitId: number | null }>();
    await Promise.all(
      unmatched.map(async (name) => {
        const res = await fetch("/api/ingredients", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ name }),
        });
        if (!res.ok) throw new Error(`Couldn't add the ingredient “${name}”.`);
        const ingredient = await res.json();
        created.set(name.toLowerCase(), {
          id: ingredient.id,
          defaultUnitId: ingredient.defaultUnitId,
        });
      })
    );

    const eachUnitId = units.find((u) => u.name === "each")?.id ?? 0;
    return named.map((ing) => {
      const line = parsedLines.get(ing.key);
      if (line) {
        return {
          ...ing,
          ingredientId: line.ingredientId,
          quantity: ing.quantity > 0 ? ing.quantity : line.quantity,
          unitId: ing.unitId || line.unitId,
          notes: ing.notes || line.notes || "",
        };
      }
      const match =
        ing.ingredientId === 0 ? created.get(ing.ingredientName.trim().toLowerCase()) : undefined;
      const unitId = ing.unitId || match?.defaultUnitId || eachUnitId;
      if (!unitId) throw new Error(`Pick a unit for “${ing.ingredientName.trim()}”.`);
      return {
        ...ing,
        ingredientId: match?.id ?? ing.ingredientId,
        quantity: ing.quantity > 0 ? ing.quantity : 0,
        unitId,
      };
    });
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setSaveError(null);

    // A name typed into "Add an author…" but never confirmed still counts.
    const pendingAuthor = newAuthor?.trim();
    const author = pendingAuthor
      ? resolveTypedAuthor(pendingAuthor)
      : { authorId: form.authorId, authorName: form.authorName };

    let ingredients: RecipeIngredientRow[];
    try {
      ingredients = await resolveIngredientRows();
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : "Couldn't save the ingredients.");
      setSaving(false);
      return;
    }

    const payload = {
      name: form.name,
      description: form.description || undefined,
      instructions: form.instructions,
      servings: form.servings,
      prepTimeMinutes: form.prepTimeMinutes || undefined,
      cookTimeMinutes: form.cookTimeMinutes || undefined,
      sourceType: form.sourceType,
      sourceUrl: form.sourceType === "WEBSITE" ? form.sourceUrl || undefined : undefined,
      sourceBookTitle: form.sourceType === "BOOK" ? form.sourceBookTitle || undefined : undefined,
      sourceBookPage: form.sourceType === "BOOK" ? form.sourceBookPage || undefined : undefined,
      authorId: author.authorId,
      authorName: author.authorId == null ? author.authorName.trim() || null : null,
      imageUrl: form.imageUrl.trim() || undefined,
      // Only on create: contribute the new recipe into a cookbook.
      bookId: !recipeId && bookId ? bookId : undefined,
      isFavorite: form.isFavorite,
      ingredients: ingredients.map((ing, idx) => ({
        ingredientId: ing.ingredientId,
        quantity: ing.quantity,
        unitId: ing.unitId,
        notes: ing.notes || undefined,
        optional: ing.optional,
        sortOrder: idx,
        section: ing.section.trim() || null,
      })),
      tagIds: form.tagIds,
    };

    const url = recipeId ? `/api/recipes/${recipeId}` : "/api/recipes";
    const method = recipeId ? "PUT" : "POST";

    try {
      const res = await fetch(url, {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => null);
        setSaveError(
          typeof data?.error === "string"
            ? data.error
            : "Couldn't save the recipe. Check the fields and try again."
        );
        return;
      }
      const recipe = await res.json();
      trackEvent(recipeId ? "recipe_updated" : "recipe_created", { source_type: form.sourceType });
      router.push(`/recipes/${recipe.id}`);
    } catch {
      setSaveError("Couldn't reach the server. Try again.");
    } finally {
      setSaving(false);
    }
  }

  // Which import panel shows. New recipes follow the start tiles; editing
  // follows the saved source, as before.
  const showLink = recipeId ? form.sourceType === "WEBSITE" : startMode === "link";
  const showPhoto = recipeId ? form.sourceType !== "WEBSITE" : startMode === "photo";

  function chooseStart(mode: "link" | "photo" | "type") {
    setStartMode(mode);
    if (mode === "link") {
      updateForm("sourceType", "WEBSITE");
      // The URL field mounts on the next render.
      setTimeout(() => sourceUrlRef.current?.focus(), 0);
    } else if (form.sourceType === "WEBSITE") {
      updateForm("sourceType", "PERSONAL");
    }
  }

  const startTiles = [
    { mode: "link" as const, icon: Globe, title: "Paste a link", hint: "Fill it in from a recipe website." },
    { mode: "photo" as const, icon: Camera, title: "From a photo", hint: "A recipe card, note or cookbook page." },
    { mode: "type" as const, icon: PenLine, title: "Type it in", hint: "Write it yourself." },
  ];

  return (
    <form onSubmit={handleSubmit} className="space-y-6">
      {/* How to start (new recipes) or re-import (editing) */}
      <Card>
        <CardHeader>
          <CardTitle className="text-xl">{recipeId ? "Import" : "How do you want to start?"}</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          {/* Shared by the photo buttons and the screenshot fallback offered
              when a URL import fails. This one is the photo library. */}
          <input
            ref={fileInputRef}
            type="file"
            accept="image/*"
            onChange={handlePhotoUpload}
            className="hidden"
            id="photo-upload"
          />
          {/* The camera: the only input that sets capture. */}
          <input
            ref={cameraInputRef}
            type="file"
            accept="image/*"
            capture="environment"
            onChange={handlePhotoUpload}
            className="hidden"
            id="photo-capture"
          />
          {!recipeId && (
            <>
              <div className="grid gap-3 sm:grid-cols-3">
                {startTiles.map((t) => (
                  <button
                    key={t.mode}
                    type="button"
                    aria-pressed={startMode === t.mode}
                    onClick={() => chooseStart(t.mode)}
                    className={cn(
                      "flex flex-col gap-1 rounded-2xl border bg-card p-4 text-left transition-colors hover:bg-muted focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-ring",
                      startMode === t.mode && "bg-brand-soft ring-2 ring-brand hover:bg-brand-soft"
                    )}
                  >
                    <t.icon className="h-5 w-5 text-primary" aria-hidden="true" />
                    <span className="font-semibold">{t.title}</span>
                    <span className="text-sm text-muted-foreground">{t.hint}</span>
                  </button>
                ))}
              </div>
              <p className="text-sm text-muted-foreground">
                Bringing in several recipes from a document or Google Drive? Use <strong>Import</strong> on your{" "}
                <Link href="/recipes" className="text-primary underline">
                  Recipes page
                </Link>
                .
              </p>
            </>
          )}

          {showLink && (
            <div className="space-y-3">
              <div className="space-y-2">
                <Label htmlFor="sourceUrl">Website URL</Label>
                <div className="flex gap-2">
                  <Input
                    ref={sourceUrlRef}
                    id="sourceUrl"
                    type="url"
                    value={form.sourceUrl}
                    onChange={(e) => updateForm("sourceUrl", e.target.value)}
                    placeholder="https://www.allrecipes.com/recipe/..."
                    className="flex-1"
                  />
                  <Button
                    type="button"
                    onClick={handleScrapeUrl}
                    disabled={scraping || !form.sourceUrl}
                  >
                    {scraping ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <Globe className="h-4 w-4" />
                    )}
                    {scraping ? "Importing..." : "Import"}
                  </Button>
                </div>
              </div>
              <p className="text-xs text-muted-foreground">
                Paste a recipe URL and click Import to auto-fill the recipe details
              </p>

              {urlImportError && (
                <div
                  role="alert"
                  className="space-y-3 rounded-xl border border-destructive/30 bg-destructive/5 p-4 text-sm"
                >
                  <p className="font-medium text-destructive">{urlImportError.message}</p>
                  <p className="text-muted-foreground">You can still add this recipe:</p>
                  <div className="space-y-2">
                    <Label htmlFor="pastedIngredients">
                      Paste the ingredients, one per line. Paste the steps into Instructions below.
                    </Label>
                    <Textarea
                      id="pastedIngredients"
                      value={pastedIngredients}
                      onChange={(e) => setPastedIngredients(e.target.value)}
                      rows={4}
                      placeholder={"2 cups flour\n1 tsp salt"}
                    />
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={addPastedIngredients}
                      disabled={!pastedIngredients.trim()}
                    >
                      <Plus className="h-4 w-4" />
                      Add ingredients
                    </Button>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={importScreenshot}
                      disabled={parsingPhoto}
                    >
                      {parsingPhoto ? (
                        <Loader2 className="h-4 w-4 animate-spin" />
                      ) : (
                        <Upload className="h-4 w-4" />
                      )}
                      {parsingPhoto ? "Reading photo..." : "Import a screenshot or photo"}
                    </Button>
                    <Button type="button" variant="outline" size="sm" onClick={tryAnotherUrl}>
                      <Globe className="h-4 w-4" />
                      Try another URL
                    </Button>
                  </div>
                  {urlImportError.code === "TIMEOUT" && (
                    <p className="text-xs text-muted-foreground">
                      Slow sites sometimes answer on a second try, so importing again in a minute may work.
                    </p>
                  )}
                </div>
              )}
            </div>
          )}

          {showPhoto && (
            <div className="space-y-2">
              <Label>Upload photo of recipe</Label>
              <div className="flex flex-wrap gap-2">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => fileInputRef.current?.click()}
                  disabled={parsingPhoto}
                >
                  {parsingPhoto ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <Upload className="h-4 w-4" />
                  )}
                  {parsingPhoto ? "Parsing..." : "Upload photo"}
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => cameraInputRef.current?.click()}
                  disabled={parsingPhoto}
                >
                  <Camera className="h-4 w-4" />
                  Take photo
                </Button>
              </div>
              <p className="text-xs text-muted-foreground">
                Take or upload a photo of a recipe card, handwritten note or cookbook page to auto-extract the recipe
              </p>
            </div>
          )}

          {importError && (
            <p className="text-sm text-destructive">{importError}</p>
          )}
        </CardContent>
      </Card>

      {/* Raw imported ingredients (from scrape/photo) */}
      {rawIngredients.length > 0 && (
        <Card className="border-transparent bg-brand-soft">
          <CardHeader className="pb-2">
            <CardTitle className="text-xl">Imported ingredients</CardTitle>
          </CardHeader>
          <CardContent className="space-y-2">
            <p className="text-sm text-muted-foreground">
              We couldn&apos;t match these automatically. Add each one in Ingredients below.
            </p>
            <ul className="space-y-1">
              {rawIngredients.map((ing, i) => (
                <li key={i} className="text-sm">
                  {ing}
                </li>
              ))}
            </ul>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => setRawIngredients([])}
            >
              Dismiss
            </Button>
          </CardContent>
        </Card>
      )}

      {/* Basic Info */}
      <Card>
        <CardHeader>
          <CardTitle className="text-xl">Details</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="name">Recipe name</Label>
            <Input
              id="name"
              value={form.name}
              onChange={(e) => updateForm("name", e.target.value)}
              required
            />
          </div>

          <div className="space-y-2">
            <Label htmlFor="description">Description <span className="font-normal text-muted-foreground">(optional)</span></Label>
            <Textarea
              id="description"
              value={form.description}
              onChange={(e) => updateForm("description", e.target.value)}
              rows={2}
            />
          </div>

          <div className="space-y-2">
            <Label htmlFor="imageUrl">Photo <span className="font-normal text-muted-foreground">(optional)</span></Label>
            <div className="flex items-start gap-3">
              {form.imageUrl && (
                // Plain <img>: the src is whatever the user is typing, which next/image
                // would reject until it is a complete, valid URL.
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={form.imageUrl}
                  alt="Recipe preview"
                  className="h-16 w-16 shrink-0 rounded-xl border object-cover"
                />
              )}
              <div className="flex-1 space-y-2">
                <input
                  ref={photoUploadRef}
                  type="file"
                  accept="image/*"
                  className="hidden"
                  onChange={handlePhotoFileUpload}
                />
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => photoUploadRef.current?.click()}
                  disabled={uploadingPhoto}
                >
                  {uploadingPhoto ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <Upload className="h-4 w-4" />
                  )}
                  {uploadingPhoto ? "Uploading…" : form.imageUrl ? "Change photo" : "Upload photo"}
                </Button>
                <Input
                  id="imageUrl"
                  type="url"
                  value={form.imageUrl}
                  onChange={(e) => updateForm("imageUrl", e.target.value)}
                  placeholder="…or paste an image URL"
                />
              </div>
            </div>
            <p className="text-xs text-muted-foreground">
              Upload a photo from your device, or paste an image link. Auto-filled when importing from a website.
            </p>
          </div>

          {/* Credit a person in the app, or anyone else by name ("Grandma Jean"). */}
          <div className="space-y-2">
            <Label>Author</Label>
            {newAuthor == null ? (
              <Select value={authorValue} onValueChange={(v) => chooseAuthor(v ?? "none")}>
                <SelectTrigger>
                  <SelectValue>
                    {form.authorId != null
                      ? members.find((m) => m.id === form.authorId)?.name ?? "Unassigned"
                      : form.authorName || "Unassigned"}
                  </SelectValue>
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="none">Unassigned</SelectItem>
                  {members.length > 0 && (
                    <SelectGroup>
                      <SelectLabel>In the app</SelectLabel>
                      {members.map((m) => (
                        <SelectItem key={m.id} value={`user:${m.id}`}>
                          {m.name}
                        </SelectItem>
                      ))}
                    </SelectGroup>
                  )}
                  {nameOptions.length > 0 && (
                    <SelectGroup>
                      <SelectLabel>Other authors</SelectLabel>
                      {nameOptions.map((name) => (
                        <SelectItem key={name} value={`name:${name}`}>
                          {name}
                        </SelectItem>
                      ))}
                    </SelectGroup>
                  )}
                  <SelectItem value="new">
                    <Plus className="h-3.5 w-3.5" />
                    Add an author…
                  </SelectItem>
                </SelectContent>
              </Select>
            ) : (
              <div className="flex gap-2">
                <Input
                  autoFocus
                  value={newAuthor}
                  maxLength={200}
                  placeholder="Author's name"
                  aria-label="New author's name"
                  onChange={(e) => setNewAuthor(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      addAuthor();
                    } else if (e.key === "Escape") {
                      setNewAuthor(null);
                    }
                  }}
                />
                <Button type="button" variant="outline" onClick={addAuthor} disabled={!newAuthor.trim()}>
                  Add
                </Button>
                <Button type="button" variant="ghost" onClick={() => setNewAuthor(null)}>
                  Cancel
                </Button>
              </div>
            )}
          </div>

          <div className="space-y-2">
            <Label htmlFor="sourceType">Where&apos;s it from?</Label>
            <Select
              value={form.sourceType}
              onValueChange={(v) => updateForm("sourceType", v ?? "PERSONAL")}
            >
              <SelectTrigger id="sourceType">
                <SelectValue>
                  {{ PERSONAL: "Personal recipe", WEBSITE: "Website", BOOK: "Cookbook / book", BLOG: "Blog post" }[form.sourceType] ?? "Personal recipe"}
                </SelectValue>
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="PERSONAL">Personal recipe</SelectItem>
                <SelectItem value="WEBSITE">Website</SelectItem>
                <SelectItem value="BOOK">Cookbook / book</SelectItem>
              </SelectContent>
            </Select>
          </div>

          {form.sourceType === "WEBSITE" && !showLink && (
            <div className="space-y-2">
              <Label htmlFor="sourceUrlDetails">Website URL</Label>
              <Input
                id="sourceUrlDetails"
                type="url"
                value={form.sourceUrl}
                onChange={(e) => updateForm("sourceUrl", e.target.value)}
                placeholder="https://..."
              />
            </div>
          )}

          {form.sourceType === "BOOK" && (
            <div className="space-y-4">
              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-2">
                  <Label htmlFor="bookTitle">Book title</Label>
                  <Input
                    id="bookTitle"
                    value={form.sourceBookTitle}
                    onChange={(e) =>
                      updateForm("sourceBookTitle", e.target.value)
                    }
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="bookPage">Page</Label>
                  <Input
                    id="bookPage"
                    value={form.sourceBookPage}
                    onChange={(e) =>
                      updateForm("sourceBookPage", e.target.value)
                    }
                  />
                </div>
              </div>
            </div>
          )}


          <div className="grid gap-4 sm:grid-cols-3">
            <div className="space-y-2">
              <Label htmlFor="servings">Servings</Label>
              <Input
                id="servings"
                type="number"
                min={1}
                value={form.servings}
                onChange={(e) =>
                  updateForm("servings", parseInt(e.target.value, 10) || 1)
                }
                required
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="prepTime">Prep time (min) <span className="font-normal text-muted-foreground">(optional)</span></Label>
              <Input
                id="prepTime"
                type="number"
                min={0}
                value={form.prepTimeMinutes ?? ""}
                onChange={(e) =>
                  updateForm(
                    "prepTimeMinutes",
                    e.target.value ? parseInt(e.target.value, 10) : null
                  )
                }
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="cookTime">Cook time (min) <span className="font-normal text-muted-foreground">(optional)</span></Label>
              <Input
                id="cookTime"
                type="number"
                min={0}
                value={form.cookTimeMinutes ?? ""}
                onChange={(e) =>
                  updateForm(
                    "cookTimeMinutes",
                    e.target.value ? parseInt(e.target.value, 10) : null
                  )
                }
              />
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Ingredients, grouped into sections for multi-part recipes */}
      <Card>
        <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-3">
          <CardTitle className="text-xl">Ingredients</CardTitle>
          <div className="flex flex-wrap gap-2">
            <Button type="button" variant="outline" size="sm" onClick={addSection}>
              <Plus className="h-4 w-4" />
              Add section
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() =>
                addIngredient(form.ingredients[form.ingredients.length - 1]?.section ?? "")
              }
            >
              <Plus className="h-4 w-4" />
              Add ingredient
            </Button>
          </div>
        </CardHeader>
        <CardContent className="space-y-3">
          {ingredientGroups.map((group, groupIndex) => {
            const sectioned = ingredientGroups.length > 1 || group.section !== "";
            return (
              <div
                key={group.rows[0].row.key}
                className={
                  sectioned ? "space-y-2 rounded-2xl border-[1.5px] border-dashed border-input p-3" : "space-y-2"
                }
              >
                {sectioned && (
                  <SectionNameInput
                    key={group.section}
                    value={group.section}
                    onCommit={(name) => commitSectionName(groupIndex, name)}
                  />
                )}
                {group.rows.map(({ row, index }) => (
                  <IngredientInput
                    key={row.key}
                    row={row}
                    units={units}
                    onChange={(updated) => updateIngredient(index, updated)}
                    onRemove={() => removeIngredient(index)}
                  />
                ))}
                {sectioned && (
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => addIngredient(group.section)}
                  >
                    <Plus className="h-3.5 w-3.5" />
                    Add to this section
                  </Button>
                )}
              </div>
            );
          })}
          {ingredientGroups.length > 1 && (
            <p className="text-xs text-muted-foreground">
              Sections keep a multi-part recipe readable (filling, topping, sauce). Clear a
              section name to fold those ingredients back into the main list.
            </p>
          )}
        </CardContent>
      </Card>

      {/* Instructions */}
      <Card>
        <CardHeader>
          <CardTitle className="text-xl">Instructions</CardTitle>
        </CardHeader>
        <CardContent>
          <Textarea
            value={form.instructions}
            onChange={(e) => updateForm("instructions", e.target.value)}
            rows={8}
            placeholder="Step-by-step instructions..."
            required
          />
        </CardContent>
      </Card>

      {/* Tags */}
      <Card>
        <CardHeader>
          <CardTitle className="text-xl">Tags</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          <div className="flex flex-wrap gap-2">
            {allTags.map((tag) => (
              <Badge
                key={tag.id}
                variant="outline"
                className={cn(
                  "h-7 cursor-pointer gap-1 bg-card px-2.5 text-[13px] font-semibold transition-colors duration-200 ease-out hover:bg-muted",
                  form.tagIds.includes(tag.id) &&
                    "border-transparent bg-brand font-bold text-brand-foreground hover:bg-brand/85"
                )}
                onClick={() => toggleTag(tag.id)}
              >
                {tag.name}
                {canDeleteTag(tag) && (
                  <button
                    type="button"
                    aria-label={`Delete category ${tag.name}`}
                    className="-mr-0.5 ml-0.5 rounded-full opacity-60 transition-opacity duration-200 ease-out hover:opacity-100 focus-visible:opacity-100 focus-visible:outline-2 focus-visible:outline-ring"
                    onClick={(e) => {
                      e.stopPropagation();
                      deleteTag(tag);
                    }}
                  >
                    <X className="h-3 w-3" />
                  </button>
                )}
              </Badge>
            ))}
          </div>
          <p className="text-xs text-muted-foreground">
            Standard categories are shared by everyone. Categories you add belong to your
            household — the ✕ removes one of your own.
          </p>
          <div className="flex gap-2">
            <Input
              placeholder="New tag name"
              value={newTagName}
              onChange={(e) => setNewTagName(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  createTag();
                }
              }}
              className="w-48"
            />
            <Button type="button" variant="outline" size="sm" onClick={createTag}>
              Add tag
            </Button>
          </div>
        </CardContent>
      </Card>

      {/* Submit */}
      {saveError && <p role="alert" className="text-sm text-destructive">{saveError}</p>}
      <div className="sticky bottom-[calc(4.5rem+env(safe-area-inset-bottom))] z-10 flex justify-end gap-3 rounded-2xl border bg-card/95 p-3 backdrop-blur sm:bottom-4">
        <Button type="button" variant="ghost" size="lg" onClick={() => router.back()}>
          Cancel
        </Button>
        <Button type="submit" size="lg" disabled={saving}>
          {saving && <Loader2 className="h-4 w-4 animate-spin" />}
          {recipeId ? "Save changes" : "Save recipe"}
        </Button>
      </div>
    </form>
  );
}
