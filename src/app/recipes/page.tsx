"use client";

import { useState, useEffect, useCallback, useRef } from "react";
import Link from "next/link";
import { Button, buttonVariants } from "@/components/ui/button";
import { SearchInput } from "@/components/shared/SearchInput";
import { RecipeCard } from "@/components/recipes/RecipeCard";
import { RecipeFilters } from "@/components/recipes/RecipeFilters";
import { useDriveImport } from "@/components/recipes/DriveImportButton";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { PageContainer } from "@/components/shared/PageContainer";
import { PageHeader } from "@/components/shared/PageHeader";
import {
  Plus,
  Upload,
  Loader2,
  UtensilsCrossed,
  ChevronDown,
  HardDriveDownload,
  FileText,
  Globe,
  Camera,
  BookOpen,
} from "lucide-react";
import { PageLoader } from "@/components/shared/PageLoader";
import { EmptyState } from "@/components/shared/EmptyState";

interface Tag {
  id: number;
  name: string;
}

interface Recipe {
  id: number;
  name: string;
  description: string | null;
  servings: number;
  prepTimeMinutes: number | null;
  cookTimeMinutes: number | null;
  sourceType: string;
  imageUrl: string | null;
  isFavorite: boolean;
  tags: { tag: Tag }[];
  author?: { id: number; name: string } | null;
  authorName?: string | null;
}

const PAGE_SIZE = 24;

export default function RecipesPage() {
  const [recipes, setRecipes] = useState<Recipe[]>([]);
  const [total, setTotal] = useState(0);
  const [tags, setTags] = useState<Tag[]>([]);
  const [search, setSearch] = useState("");
  const [importingDoc, setImportingDoc] = useState(false);
  const [importingDrive, setImportingDrive] = useState(false);
  const [importResult, setImportResult] = useState<string | null>(null);
  const [sourceType, setSourceType] = useState("ALL");
  const [selectedTagIds, setSelectedTagIds] = useState<number[]>([]);
  const [favoritesOnly, setFavoritesOnly] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  // Only surface per-recipe authorship when the household is actually shared.
  const [multiMember, setMultiMember] = useState(false);
  const docInputRef = useRef<HTMLInputElement>(null);

  const buildParams = useCallback(
    (page: number) => {
      const params = new URLSearchParams();
      if (search) params.set("q", search);
      if (sourceType !== "ALL") params.set("sourceType", sourceType);
      if (selectedTagIds.length > 0) params.set("tagIds", selectedTagIds.join(","));
      if (favoritesOnly) params.set("favorites", "true");
      params.set("page", String(page));
      params.set("limit", String(PAGE_SIZE));
      return params;
    },
    [search, sourceType, selectedTagIds, favoritesOnly]
  );

  const fetchRecipes = useCallback(async () => {
    setLoading(true);
    const res = await fetch(`/api/recipes?${buildParams(1)}`);
    if (res.ok) {
      const data = await res.json();
      setRecipes(data.recipes);
      setTotal(data.total ?? data.recipes.length);
    }
    setLoading(false);
  }, [buildParams]);

  async function importDocument(file: File) {
    setImportingDoc(true);
    setImportResult(null);
    const formData = new FormData();
    formData.append("document", file);
    const res = await fetch("/api/recipes/import-doc", { method: "POST", body: formData });
    if (res.ok) {
      const data = await res.json();
      setImportResult(`Imported ${data.imported} recipe${data.imported !== 1 ? "s" : ""}`);
      fetchRecipes();
    } else {
      // Show the server's reason (the daily AI limit, a file that's
      // too large) instead of a bare failure.
      const data = await res.json().catch(() => null);
      setImportResult(data?.error || "Import failed");
    }
    setImportingDoc(false);
  }

  // Mounted here, not inside the menu: the menu popup unmounts when it closes,
  // and the Google token callback and multi-file import must outlive it.
  const drive = useDriveImport({
    onBusyChange: setImportingDrive,
    onStatus: setImportResult,
    onImported: fetchRecipes,
  });
  const importing = importingDoc || importingDrive;

  function clearFilters() {
    setSearch("");
    setSourceType("ALL");
    setSelectedTagIds([]);
    setFavoritesOnly(false);
  }

  async function loadMore() {
    setLoadingMore(true);
    const nextPage = Math.floor(recipes.length / PAGE_SIZE) + 1;
    const res = await fetch(`/api/recipes?${buildParams(nextPage)}`);
    if (res.ok) {
      const data = await res.json();
      setRecipes((prev) => [...prev, ...data.recipes]);
      if (typeof data.total === "number") setTotal(data.total);
    }
    setLoadingMore(false);
  }

  useEffect(() => {
    fetch("/api/tags").then((r) => r.json()).then(setTags);
    fetch("/api/household/members")
      .then((r) => (r.ok ? r.json() : []))
      .then((m) => setMultiMember(Array.isArray(m) && m.length > 1))
      .catch(() => {});
  }, []);

  useEffect(() => {
    const timer = setTimeout(fetchRecipes, 300);
    return () => clearTimeout(timer);
  }, [fetchRecipes]);

  function toggleTag(tagId: number) {
    setSelectedTagIds((prev) =>
      prev.includes(tagId) ? prev.filter((id) => id !== tagId) : [...prev, tagId]
    );
  }

  // An empty result with a search or filter on means "no match", not "no
  // recipes".
  const filtering = Boolean(search) || sourceType !== "ALL" || selectedTagIds.length > 0 || favoritesOnly;

  return (
    <PageContainer>
      {drive.overlay}
      <PageHeader
        title="Recipes"
        description="Your recipe collection"
        actions={
          <>
            <DropdownMenu>
              <DropdownMenuTrigger
                disabled={importing}
                className={buttonVariants({ variant: "outline", size: "lg" })}
              >
                {importing ? <Loader2 className="animate-spin" /> : <Upload />}
                {importing ? "Importing…" : "Import"}
                {!importing && <ChevronDown />}
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-72">
                {drive.available && (
                  <DropdownMenuItem
                    disabled={!drive.ready}
                    onClick={() => drive.start()}
                    className="items-start gap-3 py-2"
                  >
                    <HardDriveDownload className="mt-0.5" />
                    <span className="flex flex-col">
                      <span className="font-semibold">From Google Drive</span>
                      <span className="text-xs text-muted-foreground">
                        {drive.ready ? "Google Docs, Word, PDF or text. Up to 10 files." : "Connecting…"}
                      </span>
                    </span>
                  </DropdownMenuItem>
                )}
                <DropdownMenuItem
                  onClick={() => docInputRef.current?.click()}
                  className="items-start gap-3 py-2"
                >
                  <FileText className="mt-0.5" />
                  <span className="flex flex-col">
                    <span className="font-semibold">Upload a document</span>
                    <span className="text-xs text-muted-foreground">Word, PDF or text file.</span>
                  </span>
                </DropdownMenuItem>
                <DropdownMenuSeparator />
                <DropdownMenuItem render={<Link href="/recipes/new?start=link" />} className="gap-3 py-2">
                  <Globe />
                  <span className="font-semibold">From a website link</span>
                </DropdownMenuItem>
                <DropdownMenuItem render={<Link href="/recipes/new?start=photo" />} className="gap-3 py-2">
                  <Camera />
                  <span className="font-semibold">From a photo</span>
                </DropdownMenuItem>
                <DropdownMenuSeparator />
                <DropdownMenuItem render={<Link href="/recipes/library" />} className="gap-3 py-2">
                  <BookOpen />
                  <span className="font-semibold">Browse recipe library</span>
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
            <Link href="/recipes/new" className={buttonVariants({ size: "lg" })}>
              <Plus strokeWidth={2.5} />
              Add recipe
            </Link>
          </>
        }
      />

      <input
        ref={docInputRef}
        type="file"
        accept=".txt,.md,.docx,.pdf,text/*"
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = "";
          if (file) void importDocument(file);
        }}
      />

      {importResult && (
        <div
          role="status"
          aria-live="polite"
          className="flex items-center justify-between gap-3 rounded-2xl border bg-card px-4 py-3 text-sm font-medium"
        >
          <span className="flex items-center gap-2">
            {importing && <Loader2 className="h-4 w-4 shrink-0 animate-spin" />}
            {importResult}
          </span>
          <Button variant="ghost" size="sm" onClick={() => setImportResult(null)}>
            Dismiss
          </Button>
        </div>
      )}

      <div className="space-y-3">
        <SearchInput
          value={search}
          onChange={setSearch}
          placeholder="Search recipes..."
        />
        <RecipeFilters
          sourceType={sourceType}
          onSourceTypeChange={setSourceType}
          selectedTagIds={selectedTagIds}
          onTagToggle={toggleTag}
          tags={tags}
          favoritesOnly={favoritesOnly}
          onFavoritesChange={setFavoritesOnly}
          filtering={filtering}
          onClear={clearFilters}
        />
      </div>

      {loading ? (
        <PageLoader />
      ) : recipes.length === 0 && filtering ? (
        <EmptyState
          icon={UtensilsCrossed}
          title="No matches"
          description="Try a different search or clear a filter."
        >
          <Button variant="ghost" onClick={clearFilters}>
            Clear filters
          </Button>
        </EmptyState>
      ) : recipes.length === 0 ? (
        <EmptyState
          icon={UtensilsCrossed}
          title="No recipes yet"
          description="Everything you cook, in one place. Add one by hand, paste a link, snap a photo or bring them in from Google Drive."
        >
          <Link href="/recipes/new" className={buttonVariants({ size: "lg" })}>
            <Plus strokeWidth={2.5} />
            Add your first recipe
          </Link>
          {drive.available && (
            <Button variant="outline" size="lg" disabled={importing || !drive.ready} onClick={() => drive.start()}>
              {drive.busy ? <Loader2 className="animate-spin" /> : <HardDriveDownload />}
              From Google Drive
            </Button>
          )}
          <Link href="/recipes/library" className={buttonVariants({ variant: "ghost", size: "lg" })}>
            Browse library
          </Link>
        </EmptyState>
      ) : (
        <div className="space-y-4">
          {(total > recipes.length || filtering) && (
            <p className="text-sm text-muted-foreground tabular-nums">
              {recipes.length} of {total} recipe{total === 1 ? "" : "s"}
            </p>
          )}
          <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
            {recipes.map((recipe) => (
              <RecipeCard key={recipe.id} recipe={recipe} showAuthor={multiMember} />
            ))}
          </div>
          {recipes.length < total && (
            <div className="flex justify-center pt-4">
              <Button variant="outline" size="lg" onClick={loadMore} disabled={loadingMore}>
                {loadingMore ? <Loader2 className="animate-spin" /> : null}
                Load more
              </Button>
            </div>
          )}
        </div>
      )}
    </PageContainer>
  );
}
