"use client";

import { useState, useEffect } from "react";
import { useParams } from "next/navigation";
import { RecipeForm } from "@/components/recipes/RecipeForm";
import { RecipeNotes } from "@/components/recipes/RecipeNotes";
import { UtensilsCrossed } from "lucide-react";
import Link from "next/link";
import { buttonVariants } from "@/components/ui/button-variants";
import { EmptyState } from "@/components/shared/EmptyState";
import { PageContainer } from "@/components/shared/PageContainer";
import { PageHeader } from "@/components/shared/PageHeader";
import { PageLoader } from "@/components/shared/PageLoader";
import type { RecipeIngredientRow } from "@/components/recipes/IngredientInput";

interface RecipeData {
  id: number;
  name: string;
  description: string | null;
  instructions: string;
  servings: number;
  prepTimeMinutes: number | null;
  cookTimeMinutes: number | null;
  sourceType: string;
  sourceUrl: string | null;
  sourceBookTitle: string | null;
  sourceBookPage: string | null;
  authorId: number | null;
  authorName: string | null;
  imageUrl: string | null;
  isFavorite: boolean;
  ingredients: {
    id: number;
    ingredientId: number;
    quantity: number;
    unitId: number;
    notes: string | null;
    optional: boolean;
    section: string | null;
    ingredient: { id: number; name: string };
    unit: { id: number; name: string; abbreviation: string };
  }[];
  tags: { tag: { id: number; name: string } }[];
}

export default function EditRecipePage() {
  const params = useParams();
  const [recipe, setRecipe] = useState<RecipeData | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    fetch(`/api/recipes/${params.id}`)
      .then((r) => r.json())
      .then((data) => {
        setRecipe(data);
        setLoading(false);
      });
  }, [params.id]);

  if (loading) {
    return <PageLoader />;
  }

  if (!recipe) {
    return (
      <PageContainer width="narrow">
        <EmptyState icon={UtensilsCrossed} title="Recipe not found" description="It may have been deleted.">
          <Link href="/recipes" className={buttonVariants({ size: "lg" })}>
            Back to recipes
          </Link>
        </EmptyState>
      </PageContainer>
    );
  }

  const initialIngredients: RecipeIngredientRow[] = recipe.ingredients.map(
    (ing, idx) => ({
      key: `edit-${ing.ingredientId}-${idx}`,
      section: ing.section ?? "",
      ingredientId: ing.ingredientId,
      ingredientName: ing.ingredient.name,
      quantity: ing.quantity,
      unitId: ing.unitId,
      notes: ing.notes || "",
      optional: ing.optional,
    })
  );

  return (
    <PageContainer width="narrow">
      <PageHeader
        title="Edit recipe"
        back={{ href: `/recipes/${recipe.id}`, label: recipe.name }}
      />
      <RecipeForm
        recipeId={recipe.id}
        initialData={{
          name: recipe.name,
          description: recipe.description || "",
          instructions: recipe.instructions,
          servings: recipe.servings,
          prepTimeMinutes: recipe.prepTimeMinutes,
          cookTimeMinutes: recipe.cookTimeMinutes,
          sourceType: recipe.sourceType,
          sourceUrl: recipe.sourceUrl || "",
          sourceBookTitle: recipe.sourceBookTitle || "",
          sourceBookPage: recipe.sourceBookPage || "",
          authorId: recipe.authorId ?? null,
          authorName: recipe.authorName ?? "",
          imageUrl: recipe.imageUrl || "",
          isFavorite: recipe.isFavorite,
          ingredients: initialIngredients,
          tagIds: recipe.tags.map((t) => t.tag.id),
        }}
      />
      <section className="border-t pt-8">
        <RecipeNotes recipeId={recipe.id} />
      </section>
    </PageContainer>
  );
}
