import Link from "next/link";
import Image from "next/image";
import { canOptimizeImage } from "@/lib/image";
import { Badge } from "@/components/ui/badge";
import { Clock, Heart, UtensilsCrossed } from "lucide-react";
import { decodeEntities } from "@/lib/text-clean";

interface RecipeCardProps {
  recipe: {
    id: number;
    name: string;
    description: string | null;
    servings: number;
    prepTimeMinutes: number | null;
    cookTimeMinutes: number | null;
    sourceType: string;
    imageUrl?: string | null;
    isFavorite: boolean;
    tags: { tag: { id: number; name: string } }[];
    author?: { id: number; name: string } | null;
    authorName?: string | null;
  };
  // Show which household member is credited. Only worth surfacing in shared
  // households; a typed author name ("Grandma Jean") always shows.
  showAuthor?: boolean;
}

export function RecipeCard({ recipe, showAuthor = false }: RecipeCardProps) {
  const totalTime =
    (recipe.prepTimeMinutes || 0) + (recipe.cookTimeMinutes || 0);

  const authorLabel = (showAuthor && recipe.author?.name) || recipe.authorName || null;

  return (
    <Link
      href={`/recipes/${recipe.id}`}
      className="card-lift group flex h-full flex-col overflow-hidden rounded-2xl border bg-card focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-ring"
    >
      <div className="relative aspect-[4/3] w-full overflow-hidden bg-accent">
        {recipe.imageUrl ? (
          <Image
            src={recipe.imageUrl}
            alt=""
            fill
            sizes="(min-width: 1024px) 33vw, (min-width: 640px) 50vw, 100vw"
            unoptimized={!canOptimizeImage(recipe.imageUrl)}
            className="object-cover"
          />
        ) : (
          <div className="flex h-full w-full items-center justify-center">
            <UtensilsCrossed className="h-6 w-6 text-primary/50" />
          </div>
        )}
      </div>

      <div className="flex flex-1 flex-col gap-2 p-4">
        <div className="flex items-start justify-between gap-2">
          <h3 className="font-heading line-clamp-2 text-lg leading-snug">{decodeEntities(recipe.name)}</h3>
          {recipe.isFavorite && (
            <Heart
              role="img"
              aria-label="Favorite"
              className="mt-1 h-4 w-4 shrink-0 fill-red-600 text-red-600"
            />
          )}
        </div>

        <p className="flex flex-wrap items-center gap-x-1.5 text-sm text-muted-foreground">
          {totalTime > 0 && (
            <>
              <Clock className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{totalTime} min</span>
              <span aria-hidden="true">·</span>
            </>
          )}
          <span>Serves {recipe.servings}</span>
          {authorLabel && (
            <>
              <span aria-hidden="true">·</span>
              <span>{authorLabel}</span>
            </>
          )}
        </p>

        {recipe.description && (
          <p className="line-clamp-2 text-sm leading-relaxed text-muted-foreground">
            {decodeEntities(recipe.description)}
          </p>
        )}

        {recipe.tags.length > 0 && (
          <div className="mt-auto flex flex-wrap gap-1 pt-1">
            {recipe.tags.slice(0, 3).map(({ tag }) => (
              <Badge key={tag.id} variant="tag">
                {tag.name}
              </Badge>
            ))}
            {recipe.tags.length > 3 && (
              <Badge variant="secondary" className="text-muted-foreground">
                +{recipe.tags.length - 3}
              </Badge>
            )}
          </div>
        )}
      </div>
    </Link>
  );
}
