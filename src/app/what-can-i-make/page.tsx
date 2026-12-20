"use client";

import { useState, useEffect } from "react";
import Link from "next/link";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/shared/EmptyState";
import { PageContainer } from "@/components/shared/PageContainer";
import { PageHeader } from "@/components/shared/PageHeader";
import { Badge } from "@/components/ui/badge";
import { Progress } from "@/components/ui/progress";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { buttonVariants } from "@/components/ui/button-variants";
import { Clock, Users, Check, Heart, ChevronDown, Lightbulb } from "lucide-react";
import { cn } from "@/lib/utils";
import { formatIngredient } from "@/lib/ingredient-format";
import { OptionalBadge } from "@/components/recipes/OptionalBadge";

interface MatchedIngredient {
  ingredientId: number;
  ingredientName: string;
  requiredQty: number;
  requiredUnitAbbr: string;
  availableQty: number | null;
  availableUnitAbbr: string | null;
  isMet: boolean;
  optional: boolean;
}

interface RecipeMatch {
  recipeId: number;
  recipeName: string;
  description: string | null;
  servings: number;
  prepTimeMinutes: number | null;
  cookTimeMinutes: number | null;
  sourceType: string;
  isFavorite: boolean;
  matchScore: number;
  totalRequired: number;
  matchedCount: number;
  ingredients: MatchedIngredient[];
  tags: { id: number; name: string }[];
}

export default function WhatCanIMakePage() {
  const [results, setResults] = useState<RecipeMatch[]>([]);
  const [loading, setLoading] = useState(true);
  // A slider change keeps the old results on screen, dimmed.
  const [refreshing, setRefreshing] = useState(false);
  const [minMatch, setMinMatch] = useState(0);
  const [expandedId, setExpandedId] = useState<number | null>(null);

  // A recipe with no structured ingredients can't be matched, so it would rank
  // as "0/0 ingredients". List those apart with a nudge to add ingredients.
  const ranked = results.filter((r) => r.ingredients.length > 0);
  const unlisted = results.filter((r) => r.ingredients.length === 0);

  useEffect(() => {
    fetch(`/api/what-can-i-make?minMatch=${minMatch}`)
      .then((r) => r.json())
      .then((data) => {
        setResults(data);
        setLoading(false);
        setRefreshing(false);
      });
  }, [minMatch]);

  return (
    <PageContainer>
      <PageHeader title="What can I make?" description="Recipes ranked by what you have in your pantry" />

      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-2xl border bg-card px-4 py-3">
        <Label htmlFor="minMatch" className="shrink-0 text-sm font-semibold">
          Match at least {Math.round(minMatch * 100)}%
        </Label>
        <Input
          id="minMatch"
          type="range"
          min={0}
          max={1}
          step={0.1}
          value={minMatch}
          onChange={(e) => {
            const next = parseFloat(e.target.value);
            if (next === minMatch) return;
            setRefreshing(true);
            setMinMatch(next);
          }}
          className="w-48"
        />
      </div>

      {loading ? (
        <p className="text-muted-foreground" role="status">Analyzing your pantry...</p>
      ) : ranked.length === 0 ? (
        <EmptyState
          icon={Lightbulb}
          title="No matching recipes found"
          description="Try lowering the minimum match, or add items to your pantry."
        >
          <Link href="/pantry" className={buttonVariants({ size: "lg" })}>
            Open pantry
          </Link>
        </EmptyState>
      ) : (
        <div aria-busy={refreshing} className={cn("space-y-4 transition-opacity", refreshing && "opacity-60")}>
          {ranked.map((match) => {
            const pct = Math.round(match.matchScore * 100);
            const full = pct === 100;
            const isExpanded = expandedId === match.recipeId;
            const totalTime =
              (match.prepTimeMinutes || 0) + (match.cookTimeMinutes || 0);

            return (
              <Card key={match.recipeId} className="gap-0 py-0 hover:border-input">
                <CardHeader className="py-4 sm:py-5">
                  <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                    <div className="min-w-0 space-y-1">
                      <div className="flex items-center gap-2">
                        <CardTitle className="text-xl">
                          <Link
                            href={`/recipes/${match.recipeId}`}
                            className="rounded-sm underline-offset-4 hover:underline focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none"
                          >
                            {match.recipeName}
                          </Link>
                        </CardTitle>
                        {match.isFavorite && (
                          <Heart
                            className="h-4 w-4 shrink-0 fill-primary text-primary"
                            role="img"
                            aria-label="Favorite"
                          />
                        )}
                      </div>
                      <div className="flex items-center gap-3 text-sm text-muted-foreground">
                        {totalTime > 0 && (
                          <span className="flex items-center gap-1">
                            <Clock className="h-3.5 w-3.5" />
                            {totalTime} min
                          </span>
                        )}
                        <span className="flex items-center gap-1">
                          <Users className="h-3.5 w-3.5" />
                          {match.servings}
                        </span>
                      </div>
                    </div>
                    <div className="flex items-center gap-3">
                      <Badge variant="secondary" className="tabular-nums">
                        {full && <Check strokeWidth={3} aria-hidden="true" />}
                        {pct}%
                      </Badge>
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        aria-expanded={isExpanded}
                        aria-controls={`ingredients-${match.recipeId}`}
                        onClick={() => setExpandedId(isExpanded ? null : match.recipeId)}
                      >
                        {isExpanded ? "Hide ingredients" : "Show ingredients"}
                        <ChevronDown
                          aria-hidden="true"
                          className={cn("transition-transform duration-200 ease-out", isExpanded && "rotate-180")}
                        />
                      </Button>
                    </div>
                  </div>
                </CardHeader>

                {isExpanded && (
                  <CardContent
                    id={`ingredients-${match.recipeId}`}
                    className="border-t pt-3 pb-5"
                  >
                    <div className="mb-2 space-y-1.5">
                      <div className="text-sm font-semibold tabular-nums">
                        {match.totalRequired > 0
                          ? `${match.matchedCount}/${match.totalRequired} ingredients`
                          : "All ingredients optional"}
                      </div>
                      <Progress
                        value={pct}
                        aria-label={`${pct}% of ingredients in your pantry`}
                        className={cn(
                          "w-40 [&_[data-slot=progress-track]]:h-2",
                          full
                            ? "[&_[data-slot=progress-indicator]]:bg-leaf"
                            : "[&_[data-slot=progress-indicator]]:bg-primary"
                        )}
                      />
                    </div>
                    <ul className="grid gap-x-6 sm:grid-cols-2">
                      {match.ingredients.map((ing) => {
                        const shown = formatIngredient(ing.requiredQty, ing.requiredUnitAbbr, ing.ingredientName);
                        return (
                        <li
                          key={ing.ingredientId}
                          className="flex items-center gap-3 border-b border-border/70 py-2.5"
                        >
                          <span
                            className={cn(
                              "flex size-5 shrink-0 items-center justify-center rounded-full",
                              ing.isMet ? "bg-leaf text-white" : "border-2 border-muted-foreground/60"
                            )}
                          >
                            {ing.isMet && <Check className="size-3" strokeWidth={3.5} aria-hidden="true" />}
                            <span className="sr-only">{ing.isMet ? "In pantry" : "Not in pantry"}</span>
                          </span>
                          <span className="min-w-0">
                            <span className="font-bold">
                              {shown.amount}
                            </span>{" "}
                            <span>{shown.name}</span>
                            {ing.optional && <OptionalBadge />}
                          </span>
                        </li>
                        );
                      })}
                    </ul>
                    {match.tags.length > 0 && (
                      <div className="mt-4 flex flex-wrap gap-1.5">
                        {match.tags.map((tag) => (
                          <Badge key={tag.id} variant="tag" className="text-xs">
                            {tag.name}
                          </Badge>
                        ))}
                      </div>
                    )}
                  </CardContent>
                )}
              </Card>
            );
          })}
        </div>
      )}

      {!loading && unlisted.length > 0 && (
        <details className="group rounded-2xl border bg-card">
          <summary className="flex cursor-pointer list-none items-center gap-2 px-4 py-3 font-semibold [&::-webkit-details-marker]:hidden">
            No ingredient list yet ({unlisted.length})
            <ChevronDown className="ml-auto h-4 w-4 text-muted-foreground transition-transform duration-200 group-open:rotate-180" aria-hidden="true" />
          </summary>
          <p className="px-4 pb-2 text-sm text-muted-foreground">
            These recipes can&apos;t be matched to your pantry until they have ingredients.
          </p>
          <ul className="divide-y border-t">
            {unlisted.map((recipe) => (
              <li
                key={recipe.recipeId}
                className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 px-4 py-3"
              >
                <Link
                  href={`/recipes/${recipe.recipeId}`}
                  className="min-w-0 font-semibold underline-offset-4 hover:underline"
                >
                  {recipe.recipeName}
                </Link>
                <Link
                  href={`/recipes/${recipe.recipeId}/edit`}
                  className="text-sm font-semibold text-primary underline-offset-4 hover:underline"
                >
                  Edit to add ingredients
                </Link>
              </li>
            ))}
          </ul>
        </details>
      )}
    </PageContainer>
  );
}
