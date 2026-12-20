"use client";

import { useState } from "react";
import { Printer, Share2, Trash2 } from "lucide-react";
import { MoreMenu } from "@/components/shared/MoreMenu";
import { DropdownMenuItem, DropdownMenuSeparator } from "@/components/ui/dropdown-menu";
import { DeleteRecipeButton } from "@/components/recipes/DeleteRecipeButton";
import { ShareRecipeDialog } from "@/components/recipes/ShareRecipeButton";
import { trackEvent } from "@/lib/analytics";

// The "More" menu on a recipe: share, print and delete. The dialogs live
// outside the menu so they survive it closing.
export function RecipeActions({ recipeId }: { recipeId: number }) {
  const [shareOpen, setShareOpen] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);

  return (
    <>
      <MoreMenu>
        <DropdownMenuItem onClick={() => setShareOpen(true)}>
          <Share2 />
          Share link
        </DropdownMenuItem>
        <DropdownMenuItem
          onClick={() => {
            trackEvent("recipe_print");
            window.print();
          }}
        >
          <Printer />
          Print
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem variant="destructive" onClick={() => setDeleteOpen(true)}>
          <Trash2 />
          Delete recipe
        </DropdownMenuItem>
      </MoreMenu>
      <ShareRecipeDialog recipeId={recipeId} open={shareOpen} onOpenChange={setShareOpen} />
      <DeleteRecipeButton recipeId={recipeId} open={deleteOpen} onOpenChange={setDeleteOpen} hideTrigger />
    </>
  );
}
