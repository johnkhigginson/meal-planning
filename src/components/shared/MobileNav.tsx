"use client";

import { useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { signOut, useSession } from "next-auth/react";
import {
  UtensilsCrossed,
  Package,
  Lightbulb,
  CalendarDays,
  ShoppingCart,
  Store,
  BookOpen,
  LogOut,
  Settings,
  Shield,
  Home,
  HelpCircle,
  MoreHorizontal,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { LemonLogo } from "./LemonLogo";
import { parseHiddenNav } from "@/lib/nav";
import { Sheet, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet";

// Tabs in the bottom bar. If one is hidden in settings, the first visible
// item from the "More" list is promoted so there are always four tabs.
const primaryTabs = [
  { href: "/", label: "Home", icon: Home },
  { href: "/recipes", label: "Recipes", icon: UtensilsCrossed },
  { href: "/meal-plan", label: "Plan", icon: CalendarDays },
  { href: "/grocery-list", label: "List", icon: ShoppingCart },
];

// Items in the "More" sheet
const secondaryItems = [
  { href: "/pantry", label: "Pantry", icon: Package },
  { href: "/what-can-i-make", label: "What can I make?", icon: Lightbulb },
  { href: "/books", label: "Cookbooks", icon: BookOpen },
  { href: "/stores", label: "Stores", icon: Store },
];

const rowClass =
  "flex min-h-11 w-full items-center gap-3 rounded-xl px-4 py-3 text-sm transition-colors";

export function MobileNav() {
  const [moreOpen, setMoreOpen] = useState(false);
  const pathname = usePathname();
  const { data: session } = useSession();

  const hidden = parseHiddenNav((session?.user as { hiddenNavItems?: string } | undefined)?.hiddenNavItems);
  const visibleTabs = primaryTabs.filter((t) => !hidden.has(t.href));
  const visibleSecondary = secondaryItems.filter((i) => !hidden.has(i.href));
  const promoted = visibleSecondary.slice(0, Math.max(0, primaryTabs.length - visibleTabs.length));
  const tabs = [...visibleTabs, ...promoted];
  const secondary = visibleSecondary.slice(promoted.length);
  const systemRole = (session?.user as { systemRole?: string } | undefined)?.systemRole;
  const canAdmin = systemRole === "ADMIN" || systemRole === "CONTRIBUTOR";

  function isActive(href: string) {
    return pathname === href || (href !== "/" && pathname.startsWith(href));
  }

  const moreActive = moreOpen;

  return (
    <>
      {/* Top header bar */}
      <Link
        href="/"
        className="flex items-center gap-2 border-b bg-background px-4 py-2"
        aria-label="My Lemon Kitchen home"
      >
        <LemonLogo className="h-5 w-5" />
        <span className="font-heading text-base tracking-tight">My Lemon Kitchen</span>
      </Link>

      {/* Bottom tab bar */}
      <nav className="fixed inset-x-0 bottom-0 z-50 border-t bg-background/95 pb-[env(safe-area-inset-bottom)] backdrop-blur-sm">
        <div className="flex items-stretch justify-around">
          {tabs.map((tab) => (
            <Link
              key={tab.href}
              href={tab.href}
              className={cn(
                "flex flex-1 flex-col items-center gap-0.5 py-2 text-[11px] font-semibold transition-colors",
                isActive(tab.href) ? "text-foreground" : "text-muted-foreground"
              )}
            >
              <span
                className={cn(
                  "flex h-7 w-12 items-center justify-center rounded-full transition-colors duration-200",
                  isActive(tab.href) && "bg-brand text-brand-foreground"
                )}
              >
                <tab.icon className="h-5 w-5" />
              </span>
              {tab.label}
            </Link>
          ))}
          <button
            type="button"
            onClick={() => setMoreOpen(true)}
            className={cn(
              "flex flex-1 flex-col items-center gap-0.5 py-2 text-[11px] font-semibold transition-colors",
              moreActive ? "text-foreground" : "text-muted-foreground"
            )}
          >
            <span
              className={cn(
                "flex h-7 w-12 items-center justify-center rounded-full transition-colors duration-200",
                moreActive && "bg-brand text-brand-foreground"
              )}
            >
              <MoreHorizontal className="h-5 w-5" />
            </span>
            More
          </button>
        </div>
      </nav>

      {/* More sheet */}
      <Sheet open={moreOpen} onOpenChange={setMoreOpen}>
        <SheetContent side="bottom" className="gap-0 rounded-t-2xl pb-[env(safe-area-inset-bottom)]">
          <SheetHeader>
            <SheetTitle>More</SheetTitle>
          </SheetHeader>
          <div className="px-3 pb-3">
            {secondary.map((item) => (
              <Link
                key={item.href}
                href={item.href}
                onClick={() => setMoreOpen(false)}
                className={cn(
                  rowClass,
                  isActive(item.href)
                    ? "bg-brand-soft font-semibold text-foreground"
                    : "font-medium text-foreground hover:bg-muted"
                )}
              >
                <item.icon className="h-5 w-5" />
                {item.label}
              </Link>
            ))}
            {secondary.length > 0 && <div className="my-2 h-px bg-border" />}
            <Link
              href="/settings"
              onClick={() => setMoreOpen(false)}
              className={cn(rowClass, "font-medium", isActive("/settings") ? "bg-brand-soft font-semibold" : "hover:bg-muted")}
            >
              <Settings className="h-5 w-5" />
              Settings
            </Link>
            <Link
              href="/help"
              onClick={() => setMoreOpen(false)}
              className={cn(rowClass, "font-medium", isActive("/help") ? "bg-brand-soft font-semibold" : "hover:bg-muted")}
            >
              <HelpCircle className="h-5 w-5" />
              Help &amp; tutorial
            </Link>
            {canAdmin && (
              <Link
                href="/admin"
                onClick={() => setMoreOpen(false)}
                className={cn(rowClass, "font-medium", isActive("/admin") ? "bg-brand-soft font-semibold" : "hover:bg-muted")}
              >
                <Shield className="h-5 w-5" />
                Admin
              </Link>
            )}
            <button
              type="button"
              onClick={() => signOut({ callbackUrl: "/login" })}
              className={cn(rowClass, "font-medium text-muted-foreground hover:bg-muted hover:text-foreground")}
            >
              <LogOut className="h-5 w-5" />
              Sign out
            </button>
          </div>
          {session?.user && (
            <div className="border-t px-7 py-3 text-xs text-muted-foreground">
              <p className="font-medium">{session.user.name}</p>
              <p>{session.user.email}</p>
            </div>
          )}
        </SheetContent>
      </Sheet>
    </>
  );
}
