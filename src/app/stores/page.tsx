"use client";

import { useState, useEffect, useRef } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { PageContainer } from "@/components/shared/PageContainer";
import { PageHeader } from "@/components/shared/PageHeader";
import Link from "next/link";
import { Plus, Trash2, Star, Loader2, Store as StoreIcon } from "lucide-react";
import { PageLoader } from "@/components/shared/PageLoader";
import { EmptyState } from "@/components/shared/EmptyState";

interface Store {
  id: number;
  name: string;
  isFavorite: boolean;
  _count: { prices: number };
}

export default function StoresPage() {
  const [stores, setStores] = useState<Store[]>([]);
  const [loading, setLoading] = useState(true);
  const [newName, setNewName] = useState("");
  const [libraryStores, setLibraryStores] = useState<{ id: number; name: string }[]>([]);
  const [addingLibId, setAddingLibId] = useState<number | null>(null);
  const nameRef = useRef<HTMLInputElement>(null);
  const [deleteTarget, setDeleteTarget] = useState<Store | null>(null);

  useEffect(() => {
    Promise.all([
      fetch("/api/stores").then((r) => r.json()),
      fetch("/api/library/stores").then((r) => r.json()),
    ]).then(([s, lib]) => {
      setStores(s);
      setLibraryStores(lib);
      setLoading(false);
    });
  }, []);

  async function addStore() {
    if (!newName.trim()) return;
    const res = await fetch("/api/stores", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: newName.trim() }),
    });
    if (res.ok) {
      const store = await res.json();
      setStores((prev) => [...prev, { ...store, _count: { prices: 0 } }]);
      setNewName("");
    }
  }

  async function toggleFavorite(store: Store) {
    const res = await fetch(`/api/stores/${store.id}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: store.name, isFavorite: !store.isFavorite }),
    });
    if (res.ok) {
      setStores((prev) =>
        prev.map((s) =>
          s.id === store.id ? { ...s, isFavorite: !s.isFavorite } : s
        )
      );
    }
  }

  async function deleteStore(id: number) {
    const res = await fetch(`/api/stores/${id}`, { method: "DELETE" });
    setDeleteTarget(null);
    if (res.ok) {
      setStores((prev) => prev.filter((s) => s.id !== id));
    }
  }

  async function addFromLibrary(libStore: { id: number; name: string }) {
    setAddingLibId(libStore.id);
    const res = await fetch("/api/library/stores", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ libraryStoreId: libStore.id }),
    });
    if (res.ok) {
      const store = await res.json();
      setStores((prev) => [...prev, { ...store, _count: { prices: 0 } }]);
    }
    setAddingLibId(null);
  }

  if (loading) return <PageLoader />;

  return (
    <PageContainer>
      <PageHeader title="Stores" description="Manage stores and pricing for smart shopping lists" />

      <div className="flex flex-col gap-2 sm:flex-row">
        <Input
          ref={nameRef}
          placeholder="Store name"
          aria-label="Store name"
          value={newName}
          onChange={(e) => setNewName(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && addStore()}
          className="flex-1 sm:max-w-xs"
        />
        <Button onClick={addStore} size="lg" className="w-full sm:w-auto" disabled={!newName.trim()}>
          <Plus />
          Add store
        </Button>
      </div>

      <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
        {stores.map((store) => (
          <Card key={store.id} className="card-lift group py-0">
            <CardContent className="p-5">
              <div className="flex items-center justify-between gap-2">
                <Link href={`/stores/${store.id}`} className="min-w-0 flex-1 rounded-xl focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-ring">
                  <div className="flex flex-wrap items-center gap-2">
                    <div className="font-heading text-lg leading-snug transition-colors duration-200 ease-out group-hover:text-primary">{store.name}</div>
                    <Badge variant="secondary">
                      {store._count.prices} prices
                    </Badge>
                  </div>
                </Link>
                <div className="flex items-center gap-0.5">
                  <Button
                    variant="ghost"
                    size="icon-lg"
                    onClick={() => toggleFavorite(store)}
                    aria-label={store.isFavorite ? `Unfavorite ${store.name}` : `Favorite ${store.name}`}
                    aria-pressed={store.isFavorite}
                  >
                    <Star className={store.isFavorite ? "fill-primary text-primary" : "text-muted-foreground"} />
                  </Button>
                  <Button variant="ghost" size="icon-lg" className="text-destructive hover:text-destructive" aria-label={`Delete ${store.name}`} onClick={() => setDeleteTarget(store)}>
                    <Trash2 />
                  </Button>
                </div>
              </div>
            </CardContent>
          </Card>
        ))}

        {stores.length === 0 && (
          <EmptyState
            icon={StoreIcon}
            title="No stores yet"
            description="Add the stores you shop at to track their prices, so your grocery list can show where each item costs least."
            className="col-span-full"
          />
        )}
      </div>

      {/* Library stores */}
      {(() => {
        const storeNames = new Set(stores.map((s) => s.name));
        const available = libraryStores.filter((ls) => !storeNames.has(ls.name));
        if (available.length === 0) return null;
        return (
          <section aria-labelledby="library-heading">
            <h2 id="library-heading" className="mb-4 font-heading text-2xl">
              Add from library
            </h2>
            <div className="flex flex-wrap gap-2">
              {available.map((ls) => (
                <Button
                  key={ls.id}
                  variant="outline"
                  onClick={() => addFromLibrary(ls)}
                  disabled={addingLibId === ls.id}
                >
                  {addingLibId === ls.id ? (
                    <Loader2 className="animate-spin" />
                  ) : (
                    <Plus />
                  )}
                  {ls.name}
                </Button>
              ))}
            </div>
          </section>
        );
      })()}

      <Dialog open={deleteTarget !== null} onOpenChange={(open) => !open && setDeleteTarget(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Delete {deleteTarget?.name}?</DialogTitle>
            <DialogDescription>Its saved prices will be deleted too. This can&apos;t be undone.</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setDeleteTarget(null)}>
              Cancel
            </Button>
            <Button variant="destructive" onClick={() => deleteTarget && deleteStore(deleteTarget.id)}>
              Delete
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </PageContainer>
  );
}
