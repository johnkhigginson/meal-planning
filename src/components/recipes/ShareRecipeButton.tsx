"use client";

import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Check, Copy } from "lucide-react";

// Controlled dialog: creating the share link happens when it opens, then the
// link shows in a read-only field with a copy button.
export function ShareRecipeDialog({
  recipeId,
  open,
  onOpenChange,
}: {
  recipeId: number;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const [shareUrl, setShareUrl] = useState<string | null>(null);
  const [sharing, setSharing] = useState(false);
  const [error, setError] = useState(false);
  const [copied, setCopied] = useState(false);

  async function share() {
    setSharing(true);
    setError(false);
    const res = await fetch("/api/recipes/share", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ recipeId }),
    });
    if (res.ok) {
      const data = await res.json();
      setShareUrl(data.url);
    } else {
      setError(true);
    }
    setSharing(false);
  }

  function copy() {
    if (!shareUrl) return;
    navigator.clipboard.writeText(shareUrl);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  }

  // Create the link when the dialog opens (once).
  useEffect(() => {
    if (open && !shareUrl) void share();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Share recipe</DialogTitle>
          <DialogDescription>Anyone with this link can view the recipe.</DialogDescription>
        </DialogHeader>
        <div className="flex items-center gap-2">
          <Input
            readOnly
            aria-label="Share link"
            value={shareUrl ?? (sharing ? "Creating link…" : "")}
            onFocus={(e) => e.currentTarget.select()}
          />
          <Button onClick={copy} disabled={!shareUrl}>
            {copied ? <Check /> : <Copy />}
            {copied ? "Copied!" : "Copy link"}
          </Button>
        </div>
        {error && (
          <p role="alert" className="text-sm text-destructive">
            Couldn&apos;t create the link.{" "}
            <button type="button" className="underline" onClick={share}>
              Try again
            </button>
          </p>
        )}
        <DialogFooter>
          <Button variant="ghost" onClick={() => onOpenChange(false)}>
            Close
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
