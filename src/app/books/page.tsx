"use client";

import { useState, useEffect } from "react";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Plus, BookOpen, Trash2 } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { DropdownMenuItem } from "@/components/ui/dropdown-menu";
import { EmptyState } from "@/components/shared/EmptyState";
import { MoreMenu } from "@/components/shared/MoreMenu";
import { PageContainer } from "@/components/shared/PageContainer";
import { PageHeader } from "@/components/shared/PageHeader";
import { PageLoader } from "@/components/shared/PageLoader";

interface RecipeBook {
  id: number;
  name: string;
  description: string | null;
  _count: { entries: number };
}

export default function BooksPage() {
  const [books, setBooks] = useState<RecipeBook[]>([]);
  const [loading, setLoading] = useState(true);
  const [newName, setNewName] = useState("");
  const [creating, setCreating] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<RecipeBook | null>(null);

  useEffect(() => {
    fetch("/api/books").then((r) => r.json()).then((data) => { setBooks(data); setLoading(false); });
  }, []);

  async function createBook() {
    if (!newName.trim()) return;
    setCreating(true);
    const res = await fetch("/api/books", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: newName.trim() }),
    });
    if (res.ok) {
      const book = await res.json();
      setBooks((prev) => [book, ...prev]);
      setNewName("");
    }
    setCreating(false);
  }

  async function deleteBook(id: number) {
    await fetch(`/api/books/${id}`, { method: "DELETE" });
    setDeleteTarget(null);
    setBooks((prev) => prev.filter((b) => b.id !== id));
  }

  if (loading) return <PageLoader />;

  return (
    <PageContainer>
      <PageHeader title="Cookbooks" description="Group recipes into collections you can share or publish." />

      <div className="flex flex-col gap-2 sm:flex-row">
        <Input
          placeholder="New cookbook name"
          aria-label="New cookbook name"
          value={newName}
          onChange={(e) => setNewName(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && createBook()}
          className="flex-1 sm:max-w-xs"
        />
        <Button onClick={createBook} disabled={creating || !newName.trim()} size="lg" className="w-full sm:w-auto">
          <Plus />
          Create cookbook
        </Button>
      </div>

      {books.length === 0 ? (
        <EmptyState
          icon={BookOpen}
          title="No cookbooks yet"
          description="Create one to start organizing your recipes."
        />
      ) : (
        <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
          {books.map((book) => (
            <Card key={book.id} className="card-lift group gap-3 p-4">
              <Link
                href={`/books/${book.id}`}
                className="block rounded-xl focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-ring"
              >
                {/* Cover: a paper panel with a ruled title plate, like a cookbook jacket. */}
                <div className="flex aspect-[5/3] flex-col items-center justify-center gap-3 rounded-xl border bg-muted px-6 text-center">
                  <BookOpen className="h-5 w-5 text-primary" />
                  <h3 className="line-clamp-2 border-y-[3px] border-double border-input py-2 font-heading text-2xl leading-tight text-balance transition-colors duration-200 ease-out group-hover:text-primary">
                    {book.name}
                  </h3>
                </div>
                {book.description && (
                  <p className="mt-3 line-clamp-2 text-sm text-muted-foreground">{book.description}</p>
                )}
              </Link>
              <div className="flex items-center justify-between gap-2">
                <Badge variant="secondary">
                  {book._count.entries} recipe{book._count.entries !== 1 ? "s" : ""}
                </Badge>
                <MoreMenu label={`More actions for ${book.name}`}>
                  <DropdownMenuItem variant="destructive" onClick={() => setDeleteTarget(book)}>
                    <Trash2 />
                    Delete cookbook
                  </DropdownMenuItem>
                </MoreMenu>
              </div>
            </Card>
          ))}
        </div>
      )}

      <Dialog open={deleteTarget !== null} onOpenChange={(open) => !open && setDeleteTarget(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Delete {deleteTarget?.name}?</DialogTitle>
            <DialogDescription>
              The cookbook is deleted. Its recipes stay in your collection. This can&apos;t be undone.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setDeleteTarget(null)}>
              Cancel
            </Button>
            <Button variant="destructive" onClick={() => deleteTarget && deleteBook(deleteTarget.id)}>
              Delete
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </PageContainer>
  );
}
