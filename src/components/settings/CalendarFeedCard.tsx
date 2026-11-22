"use client";

import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { CalendarDays, Check, Copy, Loader2, RefreshCw, Power } from "lucide-react";

interface FeedState {
  enabled: boolean;
  createdAt: string | null;
}

type Pending = "regenerate" | "disable" | null;

// Household meal plan calendar feed. The URL is only shown right after it is
// issued: the server keeps a hash of the token, not the token itself.
export function CalendarFeedCard({ isOwner }: { isOwner: boolean }) {
  const [state, setState] = useState<FeedState | null>(null);
  const [url, setUrl] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [confirming, setConfirming] = useState<Pending>(null);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    fetch("/api/household/calendar-feed")
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => data && setState({ enabled: data.enabled, createdAt: data.createdAt }))
      .catch(() => setError("Couldn't load the calendar feed settings"));
  }, []);

  async function issue() {
    setBusy(true);
    setError("");
    setConfirming(null);
    const res = await fetch("/api/household/calendar-feed", { method: "POST" });
    const data = await res.json().catch(() => ({}));
    if (res.ok) {
      setState({ enabled: true, createdAt: data.createdAt });
      setUrl(data.url);
      setCopied(false);
    } else {
      setError(data.error || "Couldn't create the calendar feed");
    }
    setBusy(false);
  }

  async function disable() {
    setBusy(true);
    setError("");
    setConfirming(null);
    const res = await fetch("/api/household/calendar-feed", { method: "DELETE" });
    if (res.ok) {
      setState({ enabled: false, createdAt: null });
      setUrl(null);
    } else {
      const data = await res.json().catch(() => ({}));
      setError(data.error || "Couldn't turn off the calendar feed");
    }
    setBusy(false);
  }

  async function copy() {
    if (!url) return;
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setError("Couldn't copy. Select the link and copy it instead.");
    }
  }

  const since = state?.createdAt ? new Date(state.createdAt).toLocaleDateString() : null;

  return (
    <Card>
      <CardHeader>
        <div className="flex items-center gap-2">
          <CalendarDays className="h-5 w-5 text-primary" aria-hidden="true" />
          <CardTitle className="text-xl">Calendar feed</CardTitle>
        </div>
      </CardHeader>
      <CardContent className="space-y-4">
        <p className="text-sm text-muted-foreground">
          Show your household&apos;s meal plan on a wall calendar or calendar app (Skylight, Cozyla, Google Calendar,
          Apple Calendar). Subscribe to the link from the app&apos;s &ldquo;add calendar by URL&rdquo; option. It covers
          the past two weeks and the next two months, and updates when the app next checks.
        </p>

        {!state ? (
          <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" aria-label="Loading" />
        ) : (
          <>
            {url && (
              <div className="space-y-2">
                <Label htmlFor="calendarFeedUrl">Your feed link</Label>
                <div className="flex flex-col gap-2 sm:flex-row">
                  <Input id="calendarFeedUrl" value={url} readOnly onFocus={(e) => e.target.select()} className="font-mono text-xs" />
                  <Button type="button" variant="outline" onClick={copy} className="h-10">
                    {copied ? <Check className="mr-2 h-4 w-4" /> : <Copy className="mr-2 h-4 w-4" />}
                    {copied ? "Copied" : "Copy"}
                  </Button>
                </div>
                <p className="text-xs font-semibold text-muted-foreground">
                  Copy it now: for security it won&apos;t be shown again. Anyone with this link can see your meal plan,
                  so share it only with your calendar apps. If you lose it, regenerate a new one.
                </p>
              </div>
            )}

            {state.enabled && !url && (
              <p className="text-sm">
                The feed is on{since ? ` (link created ${since})` : ""}.{" "}
                {isOwner
                  ? "The link was shown when it was created. To get a new one, regenerate it."
                  : "Ask a household owner for the link."}
              </p>
            )}

            {!state.enabled && !isOwner && (
              <p className="text-sm">The feed is off. A household owner can turn it on.</p>
            )}

            {isOwner && (
              <div className="space-y-3">
                {!state.enabled && (
                  <Button type="button" onClick={issue} disabled={busy}>
                    {busy ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <CalendarDays className="mr-2 h-4 w-4" />}
                    Turn on calendar feed
                  </Button>
                )}

                {state.enabled && !confirming && (
                  <div className="flex flex-wrap gap-2">
                    <Button type="button" variant="outline" onClick={() => setConfirming("regenerate")} disabled={busy}>
                      <RefreshCw className="mr-2 h-4 w-4" /> Regenerate link
                    </Button>
                    <Button type="button" variant="ghost" onClick={() => setConfirming("disable")} disabled={busy}>
                      <Power className="mr-2 h-4 w-4" /> Disable feed
                    </Button>
                  </div>
                )}

                {confirming && (
                  <div role="alertdialog" aria-labelledby="calendarFeedConfirm" className="space-y-3 rounded-xl border border-dashed border-input p-3">
                    <p id="calendarFeedConfirm" className="text-sm">
                      {confirming === "regenerate"
                        ? "The current link stops working right away, on every calendar that uses it. You'll need to subscribe again with the new link."
                        : "The current link stops working right away, and calendars that use it will stop showing your meals."}
                    </p>
                    <div className="flex flex-wrap gap-2">
                      <Button
                        type="button"
                        variant={confirming === "disable" ? "destructive" : "default"}
                        onClick={confirming === "regenerate" ? issue : disable}
                        disabled={busy}
                      >
                        {busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                        {confirming === "regenerate" ? "Regenerate link" : "Disable feed"}
                      </Button>
                      <Button type="button" variant="ghost" onClick={() => setConfirming(null)} disabled={busy}>
                        Cancel
                      </Button>
                    </div>
                  </div>
                )}
              </div>
            )}
          </>
        )}

        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      </CardContent>
    </Card>
  );
}
