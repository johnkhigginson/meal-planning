"use client";

import { useState, useEffect } from "react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/shared/EmptyState";
import { PageContainer } from "@/components/shared/PageContainer";
import { PageHeader } from "@/components/shared/PageHeader";
import { Badge } from "@/components/ui/badge";
import { SearchInput } from "@/components/shared/SearchInput";
import { PageLoader } from "@/components/shared/PageLoader";
import { Plus, Check, Clock, Users, BookOpen } from "lucide-react";
import { cn } from "@/lib/utils";
import { decodeEntities } from "@/lib/text-clean";

interface LibraryRecipe {
  id: number;
  name: string;
  description: string | null;
  servings: number;
  prepTimeMinutes: number | null;
  cookTimeMinutes: number | null;
  category: string | null;
  sourceUrl: string | null;
  ingredients: { ingredient: { name: string }; quantity: number; unit: { abbreviation: string } }[];
}

export default function BrowseLibraryPage() {
  const [recipes, setRecipes] = useState<LibraryRecipe[]>([]);
  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState(true);
  const [addedIds, setAddedIds] = useState<Set<number>>(new Set());
  const [addingId, setAddingId] = useState<number | null>(null);

  useEffect(() => {
    const timer = setTimeout(() => {
      const params = search ? `?q=${encodeURIComponent(search)}` : "";
      fetch(`/api/library/recipes${params}`)
        .then((r) => r.json())
        .then((data) => {
          setRecipes(data);
          setLoading(false);
        });
    }, 300);
    return () => clearTimeout(timer);
  }, [search]);

  async function addRecipe(id: number) {
    setAddingId(id);
    const res = await fetch("/api/library/recipes", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ libraryRecipeId: id }),
    });
    if (res.ok) {
      setAddedIds((prev) => new Set(prev).add(id));
    }
    setAddingId(null);
  }

  if (loading) return <PageLoader />;

  return (
    <PageContainer>
      <PageHeader
        title="Recipe library"
        description="Browse and add recipes to your collection"
        back={{ href: "/recipes", label: "Recipes" }}
      />

      <SearchInput value={search} onChange={setSearch} placeholder="Search library..." />

      {recipes.length === 0 ? (
        <EmptyState
          icon={BookOpen}
          title={search ? "No matches" : "No recipes in the library yet"}
          description={search ? "Try a different search." : undefined}
        />
      ) : (
        <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
          {recipes.map((recipe) => {
            const totalTime = (recipe.prepTimeMinutes || 0) + (recipe.cookTimeMinutes || 0);
            const added = addedIds.has(recipe.id);
            return (
              <Card key={recipe.id} className="gap-3 p-5">
                <div className="flex items-start justify-between gap-3">
                  <h3 className="font-heading text-lg leading-snug">{decodeEntities(recipe.name)}</h3>
                  <Button
                    variant={added ? "secondary" : "outline"}
                    className={cn("shrink-0", added && "bg-leaf-soft text-leaf-ink disabled:opacity-100")}
                    onClick={() => !added && addRecipe(recipe.id)}
                    disabled={addingId === recipe.id || added}
                  >
                    {added ? (
                      <><Check /> Added</>
                    ) : (
                      <><Plus /> Add</>
                    )}
                  </Button>
                </div>
                {recipe.description && (
                  <p className="line-clamp-2 text-sm leading-relaxed text-muted-foreground">{decodeEntities(recipe.description)}</p>
                )}
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 text-sm text-muted-foreground">
                  {totalTime > 0 && (
                    <span className="flex items-center gap-1"><Clock className="h-3.5 w-3.5" />{totalTime}m</span>
                  )}
                  <span className="flex items-center gap-1"><Users className="h-3.5 w-3.5" />{recipe.servings}</span>
                  {recipe.category && <Badge variant="secondary">{recipe.category}</Badge>}
                </div>
                {recipe.ingredients.length > 0 && (
                  <p className="mt-auto border-t pt-3 text-sm leading-relaxed text-muted-foreground">
                    Ingredients: {recipe.ingredients.slice(0, 5).map((i) => i.ingredient.name).join(", ")}
                    {recipe.ingredients.length > 5 && ` +${recipe.ingredients.length - 5} more`}
                  </p>
                )}
              </Card>
            );
          })}
        </div>
      )}
    </PageContainer>
  );
}
