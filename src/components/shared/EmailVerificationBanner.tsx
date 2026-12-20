"use client";

import { useEffect, useState } from "react";
import { useSession } from "next-auth/react";
import { Button } from "@/components/ui/button";
import { MailCheck, Loader2, X } from "lucide-react";

// Dismissing hides the reminder for a week on this device.
const DISMISS_MS = 7 * 24 * 60 * 60_000;

// A gentle reminder for users who haven't confirmed their email. It never
// blocks anything; it just offers to resend the link.
export function EmailVerificationBanner() {
  const { data: session } = useSession();
  const userId = session?.user?.id;
  const impersonating = (session?.user as { impersonatedBy?: string | null } | undefined)?.impersonatedBy;
  const [show, setShow] = useState(false);
  const [sending, setSending] = useState(false);
  const [message, setMessage] = useState("");

  const dismissKey = `verify-email-dismissed:${userId}`;

  useEffect(() => {
    if (!userId || impersonating) return;
    const dismissedAt = Number(localStorage.getItem(dismissKey) || 0);
    if (Date.now() - dismissedAt < DISMISS_MS) return;
    let cancelled = false;
    fetch("/api/auth/verify-email")
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (!cancelled && data && !data.verified) setShow(true);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [userId, impersonating, dismissKey]);

  if (!show) return null;

  function dismiss() {
    localStorage.setItem(dismissKey, String(Date.now()));
    setShow(false);
  }

  async function resend() {
    setSending(true);
    setMessage("");
    const res = await fetch("/api/auth/verify-email/resend", { method: "POST" });
    const data = await res.json().catch(() => ({}));
    if (res.ok && data.alreadyVerified) {
      setShow(false);
    } else if (res.ok) {
      setMessage(`Sent! Check ${session?.user?.email ?? "your inbox"}.`);
    } else {
      setMessage(data.error || "Couldn't send the email. Please try again later.");
    }
    setSending(false);
  }

  return (
    <div
      role="status"
      className="mb-6 flex items-center gap-3 rounded-xl border bg-card px-4 py-2.5 text-sm print:hidden"
    >
      <MailCheck className="h-4 w-4 shrink-0 text-primary" aria-hidden="true" />
      <span className="min-w-0 flex-1">
        {message || "Confirm your email so you can reset your password later."}
      </span>
      <Button size="sm" variant="link" onClick={resend} disabled={sending}>
        {sending && <Loader2 className="animate-spin" />}
        Resend
      </Button>
      <Button size="icon-sm" variant="ghost" onClick={dismiss} aria-label="Dismiss email reminder">
        <X />
      </Button>
    </div>
  );
}
