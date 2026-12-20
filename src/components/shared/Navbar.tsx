"use client";

import { Fragment } from "react";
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
  LogOut,
  Settings,
  Home,
  Shield,
  BookOpen,
  HelpCircle,
} from "lucide-react";
import { LemonLogo } from "./LemonLogo";
import { cn } from "@/lib/utils";
import { parseHiddenNav } from "@/lib/nav";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuGroup,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

const navGroups = [
  [
    { href: "/", label: "Home", icon: Home },
    { href: "/recipes", label: "Recipes", icon: UtensilsCrossed },
    { href: "/books", label: "Cookbooks", icon: BookOpen },
  ],
  [
    { href: "/meal-plan", label: "Meal plan", icon: CalendarDays },
    { href: "/grocery-list", label: "Grocery list", icon: ShoppingCart },
    { href: "/stores", label: "Stores", icon: Store },
  ],
  [
    { href: "/pantry", label: "Pantry", icon: Package },
    { href: "/what-can-i-make", label: "What can I make?", icon: Lightbulb },
  ],
];

// Below 1024px the sidebar collapses to an icon rail; labels show as tooltips.
const linkBase =
  "flex min-h-10 items-center justify-center gap-3 rounded-xl px-3 py-2 text-sm transition-colors duration-200 ease-out lg:justify-start";
const linkIdle =
  "font-medium text-sidebar-foreground hover:bg-sidebar-accent hover:text-sidebar-accent-foreground";
const linkActive = "bg-brand-soft font-semibold text-foreground [&>svg]:text-primary";

export function Navbar() {
  const pathname = usePathname();
  const { data: session } = useSession();

  const hidden = parseHiddenNav((session?.user as { hiddenNavItems?: string } | undefined)?.hiddenNavItems);
  const groups = navGroups
    .map((g) => g.filter((item) => !hidden.has(item.href)))
    .filter((g) => g.length > 0);
  const systemRole = (session?.user as { systemRole?: string } | undefined)?.systemRole;
  const canAdmin = systemRole === "ADMIN" || systemRole === "CONTRIBUTOR";
  const name = session?.user?.name || session?.user?.email || "Account";

  // The left inset keeps icons clear of the notch on a phone held sideways,
  // which is wide enough to get the rail.
  return (
    <aside className="flex h-full w-[calc(4rem+env(safe-area-inset-left))] flex-col border-r border-sidebar-border bg-sidebar pl-[env(safe-area-inset-left)] lg:w-56">
      {/* Logo */}
      <Link
        href="/"
        aria-label="My Lemon Kitchen home"
        className="flex items-center justify-center gap-2.5 py-5 lg:justify-start lg:px-5"
      >
        <LemonLogo className="h-7 w-7" />
        <span className="hidden font-heading text-lg tracking-tight text-sidebar-accent-foreground lg:inline">
          My Lemon Kitchen
        </span>
      </Link>

      {/* Navigation */}
      <nav className="flex-1 space-y-0.5 overflow-y-auto px-3 pt-2">
        {groups.map((group, i) => (
          <Fragment key={i}>
            {i > 0 && <div className="mx-3 my-2 h-px bg-sidebar-border" />}
            {group.map((item) => {
              const isActive =
                pathname === item.href ||
                (item.href !== "/" && pathname.startsWith(item.href));
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  title={item.label}
                  aria-label={item.label}
                  className={cn(linkBase, isActive ? linkActive : linkIdle)}
                >
                  <item.icon className="h-4 w-4 shrink-0" />
                  <span className="hidden lg:inline">{item.label}</span>
                </Link>
              );
            })}
          </Fragment>
        ))}
      </nav>

      {/* Account */}
      {session?.user && (
        <div className="border-t border-sidebar-border px-3 py-3">
          <DropdownMenu>
            <DropdownMenuTrigger
              title="Account"
              aria-label="Account menu"
              className={cn(
                linkBase,
                linkIdle,
                "w-full cursor-pointer outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
              )}
            >
              <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-brand-soft font-semibold text-foreground">
                {name.trim().charAt(0).toUpperCase()}
              </span>
              <span className="hidden min-w-0 flex-1 truncate text-left lg:inline">{name}</span>
            </DropdownMenuTrigger>
            <DropdownMenuContent side="top" align="start" className="w-60">
              {/* Base UI's GroupLabel throws unless it sits inside a Menu.Group. */}
              <DropdownMenuGroup>
                <DropdownMenuLabel className="truncate normal-case">{session.user.email}</DropdownMenuLabel>
              </DropdownMenuGroup>
              <DropdownMenuSeparator />
              <DropdownMenuItem render={<Link href="/settings" />}>
                <Settings />
                Settings
              </DropdownMenuItem>
              <DropdownMenuItem render={<Link href="/help" />}>
                <HelpCircle />
                Help &amp; tutorial
              </DropdownMenuItem>
              {canAdmin && (
                <DropdownMenuItem render={<Link href="/admin" />}>
                  <Shield />
                  Admin
                </DropdownMenuItem>
              )}
              <DropdownMenuSeparator />
              <DropdownMenuItem onClick={() => signOut({ callbackUrl: "/login" })}>
                <LogOut />
                Sign out
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      )}
    </aside>
  );
}
