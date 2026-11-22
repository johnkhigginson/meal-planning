// Household meal plan calendar feed (/ics/{token}.ics). Pure: no DB access, so
// scripts/verify-ics.ts can check tokens, request handling and the ICS output
// on fixtures. The DB side lives in src/lib/calendar-feed-db.ts.

import { createHash, randomBytes } from "crypto";
import ical, { ICalCalendarMethod } from "ical-generator";
import { SLOT_LABELS } from "@/lib/meal-plan";
import { decodeEntities } from "@/lib/text-clean";

export const DEFAULT_TIME_ZONE = "America/Boise";
export const FEED_DAYS_BACK = 14;
export const FEED_DAYS_AHEAD = 60;
// Requests per token per hour. Several clients can share one household feed
// (phones, a wall display, a desktop), and Apple Calendar can poll every 5 to
// 15 minutes, so this leaves room for about 8 frequent pollers.
export const FEED_RATE_LIMIT = 120;
export const FEED_RATE_WINDOW_MS = 60 * 60 * 1000;
const INGREDIENTS_IN_SUMMARY = 8;
const DAY_MS = 24 * 60 * 60 * 1000;

// ─── Tokens ─────────────────────────────────────────────────────

// 32 random bytes as base64url: 43 URL-safe characters, 256 bits.
export function generateFeedToken(): string {
  return randomBytes(32).toString("base64url");
}

// Same scheme as AuthToken: the database only ever holds the hex sha256.
export function hashFeedToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

const FEED_FILE = /^([A-Za-z0-9_-]{43})\.ics$/;

// "{token}.ics" -> token, or null when the segment can't be a feed token.
export function parseFeedFile(file: string): string | null {
  return FEED_FILE.exec(file)?.[1] ?? null;
}

export function feedUrl(siteUrl: string, token: string): string {
  return `${siteUrl}/ics/${token}.ics`;
}

// ─── Dates ──────────────────────────────────────────────────────

export function isValidTimeZone(timeZone: unknown): timeZone is string {
  if (typeof timeZone !== "string" || !timeZone || timeZone.length > 64) return false;
  try {
    new Intl.DateTimeFormat("en-US", { timeZone });
    return true;
  } catch {
    return false;
  }
}

// The feed's date range as UTC midnights, matching how SQL date columns come
// back from Prisma. "Today" is the household's date, not the server's.
export function feedWindow(now: Date, timeZone: string): { from: Date; to: Date } {
  const zone = isValidTimeZone(timeZone) ? timeZone : DEFAULT_TIME_ZONE;
  const [y, m, d] = new Intl.DateTimeFormat("en-CA", { timeZone: zone, year: "numeric", month: "2-digit", day: "2-digit" })
    .format(now)
    .split("-")
    .map(Number);
  const today = Date.UTC(y, m - 1, d);
  return { from: new Date(today - FEED_DAYS_BACK * DAY_MS), to: new Date(today + FEED_DAYS_AHEAD * DAY_MS) };
}

// ─── ICS ────────────────────────────────────────────────────────

export interface FeedHousehold {
  id: number;
  name: string;
  timeZone: string;
}

export interface FeedEntry {
  id: number;
  date: Date; // SQL date as UTC midnight
  mealSlot: string;
  customName: string | null;
  updatedAt: Date;
  recipe: {
    id: number;
    name: string;
    updatedAt: Date;
    ingredients: { ingredient: { name: string } }[];
  } | null;
}

// RFC 5545 TEXT escaping. ical-generator escapes event text itself but writes
// the calendar name raw, so a household name with a newline could otherwise
// inject properties.
export function escapeIcsText(text: string): string {
  return text
    .replace(/\\/g, "\\\\")
    .replace(/;/g, "\\;")
    .replace(/,/g, "\\,")
    .replace(/\r\n|\r|\n/g, "\\n")
    .replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, "");
}

export function eventUid(entryId: number): string {
  return `meal-${entryId}@mylemonkitchen.com`;
}

function slotLabel(slot: string): string {
  return SLOT_LABELS[slot] ?? slot.charAt(0) + slot.slice(1).toLowerCase();
}

const SLOT_ORDER = Object.keys(SLOT_LABELS);

function ingredientSummary(names: string[]): string | null {
  const unique = [...new Set(names.map((n) => decodeEntities(n).trim()).filter(Boolean))];
  if (unique.length === 0) return null;
  const shown = unique.slice(0, INGREDIENTS_IN_SUMMARY).join(", ");
  const more = unique.length - INGREDIENTS_IN_SUMMARY;
  return `Ingredients: ${shown}${more > 0 ? `, and ${more} more` : ""}`;
}

// The full VCALENDAR. Output depends only on the inputs (DTSTAMP is the
// entry's last change, not the request time), so an unchanged plan produces
// identical bytes and the ETag lets polling clients get a 304.
export function buildMealPlanIcs(household: FeedHousehold, entries: FeedEntry[], siteUrl: string): string {
  const timeZone = isValidTimeZone(household.timeZone) ? household.timeZone : DEFAULT_TIME_ZONE;

  // No calendar-level timezone: with one set, ical-generator writes DTSTAMP
  // and LAST-MODIFIED as floating local times (RFC 5545 requires UTC) and
  // reads all-day dates with the server's local getters. All events are
  // all-day DATE values, so nothing needs a TZID.
  const cal = ical({
    prodId: { company: "My Lemon Kitchen", product: "Meal Plan", language: "EN" },
    name: escapeIcsText(`${household.name} Meals`),
    scale: "GREGORIAN",
    method: ICalCalendarMethod.PUBLISH,
  });

  const sorted = [...entries].sort(
    (a, b) =>
      a.date.getTime() - b.date.getTime() ||
      SLOT_ORDER.indexOf(a.mealSlot) - SLOT_ORDER.indexOf(b.mealSlot) ||
      a.id - b.id
  );

  for (const entry of sorted) {
    const name = entry.recipe ? decodeEntities(entry.recipe.name) : entry.customName?.trim() || "Meal";
    const lastModified = new Date(Math.max(entry.updatedAt.getTime(), entry.recipe?.updatedAt.getTime() ?? 0));
    const recipeUrl = entry.recipe ? `${siteUrl}/recipes/${entry.recipe.id}` : null;
    const description = entry.recipe
      ? [ingredientSummary(entry.recipe.ingredients.map((ri) => ri.ingredient.name)), `Recipe: ${recipeUrl}`]
          .filter(Boolean)
          .join("\n")
      : null;

    // Meal slots carry no time of day, so every meal is an all-day event.
    cal.createEvent({
      id: eventUid(entry.id),
      allDay: true,
      start: entry.date,
      end: new Date(entry.date.getTime() + DAY_MS),
      summary: `${slotLabel(entry.mealSlot)}: ${name}`,
      description,
      url: recipeUrl,
      stamp: lastModified,
      lastModified,
    });
  }

  // X-WR-TIMEZONE is a calendar property, so it goes before the first
  // component. ical-generator's x() would write it after the events.
  // Matched as whole lines, since the same words can appear inside escaped
  // text (a folded continuation line starts with a space, so it never matches).
  const lines = cal.toString().split("\r\n");
  const at = lines.findIndex((l) => l === "BEGIN:VEVENT" || l === "END:VCALENDAR");
  lines.splice(at, 0, `X-WR-TIMEZONE:${timeZone}`);
  return lines.join("\r\n");
}

// ─── Request handling ───────────────────────────────────────────

export function etagFor(body: string): string {
  return `"${createHash("sha256").update(body).digest("base64url").slice(0, 32)}"`;
}

// True when an If-None-Match header matches the ETag (weak or strong, any
// entry of a list, or "*").
export function etagMatches(ifNoneMatch: string | null, etag: string): boolean {
  if (!ifNoneMatch) return false;
  return ifNoneMatch
    .split(",")
    .map((tag) => tag.trim().replace(/^W\//, ""))
    .some((tag) => tag === "*" || tag === etag);
}

export interface FeedDeps {
  findHousehold(tokenHash: string): Promise<FeedHousehold | null>;
  loadEntries(householdId: number, from: Date, to: Date): Promise<FeedEntry[]>;
  // False when the caller is over the limit; retryAfter is in seconds.
  rateLimit(key: string): { ok: boolean; retryAfter: number };
  now: Date;
  siteUrl: string;
}

export interface FeedResponse {
  status: number;
  headers: Record<string, string>;
  body: string | null;
}

// The token is the only credential, so the response must not be cached by
// shared caches or leak through a Referer.
const COMMON_HEADERS = {
  "Cache-Control": "private, no-cache",
  "Referrer-Policy": "no-referrer",
  "X-Robots-Tag": "noindex, nofollow",
};

// One response for malformed, unknown and revoked tokens alike, so nothing
// reveals whether a token exists.
export const NOT_FOUND: FeedResponse = {
  status: 404,
  headers: { ...COMMON_HEADERS, "Cache-Control": "no-store", "Content-Type": "text/plain; charset=utf-8" },
  body: "Not found",
};

export async function handleFeedRequest(file: string, ifNoneMatch: string | null, deps: FeedDeps): Promise<FeedResponse> {
  const token = parseFeedFile(file);
  if (!token) return NOT_FOUND;
  const tokenHash = hashFeedToken(token);

  // Checked before the lookup and keyed on the hash, so a limited response
  // doesn't depend on whether the token exists either.
  const limit = deps.rateLimit(`ics:${tokenHash}`);
  if (!limit.ok) {
    return {
      status: 429,
      headers: { ...COMMON_HEADERS, "Content-Type": "text/plain; charset=utf-8", "Retry-After": String(limit.retryAfter) },
      body: "Too many requests",
    };
  }

  const household = await deps.findHousehold(tokenHash);
  if (!household) return NOT_FOUND;

  const { from, to } = feedWindow(deps.now, household.timeZone);
  const entries = await deps.loadEntries(household.id, from, to);
  const body = buildMealPlanIcs(household, entries, deps.siteUrl);
  const etag = etagFor(body);

  // ETag only, no Last-Modified: deleting a meal doesn't move the newest
  // timestamp, so a date-based 304 would keep serving the deleted meal.
  if (etagMatches(ifNoneMatch, etag)) {
    return { status: 304, headers: { ...COMMON_HEADERS, ETag: etag }, body: null };
  }
  return {
    status: 200,
    headers: {
      ...COMMON_HEADERS,
      "Content-Type": "text/calendar; charset=utf-8",
      "Content-Disposition": 'inline; filename="meal-plan.ics"',
      ETag: etag,
    },
    body,
  };
}
