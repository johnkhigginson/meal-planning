"use client";

import { useState } from "react";
import { Heart } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

// Filter chips are toggle buttons: outlined when off, soft lemon when on.
const chip =
  "h-8 cursor-pointer gap-1.5 bg-card px-3 text-[13px] font-semibold transition-colors duration-200 ease-out hover:bg-muted [&>svg]:size-3.5!";
const chipOn = "border-transparent bg-brand-soft text-foreground ring-1 ring-brand hover:bg-brand-soft";
const MAX_TAGS = 10;

interface Tag {
  id: number;
  name: string;
}

interface RecipeFiltersProps {
  sourceType: string;
  onSourceTypeChange: (value: string) => void;
  selectedTagIds: number[];
  onTagToggle: (tagId: number) => void;
  tags: Tag[];
  favoritesOnly: boolean;
  onFavoritesChange: (value: boolean) => void;
  filtering?: boolean;
  onClear?: () => void;
}

export function RecipeFilters({
  sourceType,
  onSourceTypeChange,
  selectedTagIds,
  onTagToggle,
  tags,
  favoritesOnly,
  onFavoritesChange,
  filtering = false,
  onClear,
}: RecipeFiltersProps) {
  const [showAllTags, setShowAllTags] = useState(false);
  // On wide screens the chip row wraps, so long tag lists collapse; on phones
  // the row scrolls sideways instead.
  const overflow = tags.length > MAX_TAGS;
  return (
    <div className="flex items-center gap-2 overflow-x-auto pb-1 [scrollbar-width:none] sm:flex-wrap sm:overflow-visible">

      <Badge
        variant="outline"
        render={<button type="button" aria-pressed={favoritesOnly} />}
        className={cn(chip, favoritesOnly && chipOn)}
        onClick={() => onFavoritesChange(!favoritesOnly)}
      >
        <Heart className="fill-primary text-primary" />
        Favorites
      </Badge>

      {tags.map((tag, i) => {
        const collapsed = overflow && !showAllTags && i >= MAX_TAGS;
        const on = selectedTagIds.includes(tag.id);
        return (
          <Badge
            key={tag.id}
            variant="outline"
            render={<button type="button" aria-pressed={on} />}
            className={cn(chip, on && chipOn, collapsed && "sm:hidden")}
            onClick={() => onTagToggle(tag.id)}
          >
            {tag.name}
          </Badge>
        );
      })}

      {overflow && (
        <Badge
          variant="outline"
          render={<button type="button" aria-expanded={showAllTags} />}
          className={cn(chip, "hidden sm:inline-flex")}
          onClick={() => setShowAllTags((v) => !v)}
        >
          {showAllTags ? "Show fewer" : `+${tags.length - MAX_TAGS} more`}
        </Badge>
      )}

      <Select value={sourceType} onValueChange={(v) => onSourceTypeChange(v ?? "ALL")}>
        <SelectTrigger className="h-8 w-auto shrink-0 rounded-full text-[13px] font-semibold" aria-label="Recipe source">
          <SelectValue placeholder="Any source">
            {{ ALL: "Any source", PERSONAL: "Personal", WEBSITE: "Website", BOOK: "Book" }[sourceType] ?? "Any source"}
          </SelectValue>
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="ALL">Any source</SelectItem>
          <SelectItem value="PERSONAL">Personal</SelectItem>
          <SelectItem value="WEBSITE">Website</SelectItem>
          <SelectItem value="BOOK">Book</SelectItem>
        </SelectContent>
      </Select>

      {filtering && onClear && (
        <Button variant="ghost" size="sm" className="shrink-0" onClick={onClear}>
          Clear filters
        </Button>
      )}
    </div>
  );
}
