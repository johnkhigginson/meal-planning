// Offline checks for the household calendar feed (src/lib/calendar-feed.ts):
// tokens, revocation and 404s through the request handler, UID stability,
// RFC 5545 escaping and folding, and a round trip through the ical.js parser.
// No DB or network needed: the handler runs against an in-memory store.
// Run: npx tsx scripts/verify-ics.ts

import ICAL from "ical.js";
import {
  buildMealPlanIcs,
  escapeIcsText,
  etagFor,
  etagMatches,
  eventUid,
  feedWindow,
  generateFeedToken,
  handleFeedRequest,
  hashFeedToken,
  isValidTimeZone,
  NOT_FOUND,
  parseFeedFile,
  type FeedDeps,
  type FeedEntry,
  type FeedHousehold,
} from "../src/lib/calendar-feed";

let failures = 0;
function eq(label: string, actual: unknown, expected: unknown) {
  const ok = JSON.stringify(actual) === JSON.stringify(expected);
  if (!ok) { failures++; console.log(`  ✗ ${label}: got ${JSON.stringify(actual)}, want ${JSON.stringify(expected)}`); }
  else console.log(`  ✓ ${label}`);
}
function check(label: string, cond: boolean, extra?: unknown) {
  if (!cond) { failures++; console.log(`  ✗ ${label}${extra === undefined ? "" : `: ${JSON.stringify(extra)}`}`); }
  else console.log(`  ✓ ${label}`);
}

const SITE = "https://mylemonkitchen.com";
const household: FeedHousehold = { id: 7, name: "Higginson", timeZone: "America/Boise" };
const day = (iso: string) => new Date(`${iso}T00:00:00Z`);

const lemonChicken = {
  id: 12,
  name: "Lemon Chicken",
  updatedAt: new Date("2026-11-01T10:00:00Z"),
  ingredients: ["chicken thighs", "lemon", "garlic", "olive oil", "oregano", "salt", "pepper", "butter", "parsley", "lemon"].map(
    (name) => ({ ingredient: { name } })
  ),
};

const entries: FeedEntry[] = [
  { id: 101, date: day("2026-11-23"), mealSlot: "DINNER", customName: null, updatedAt: new Date("2026-11-20T18:30:00Z"), recipe: lemonChicken },
  { id: 102, date: day("2026-11-23"), mealSlot: "BREAKFAST", customName: null, updatedAt: new Date("2026-11-20T18:31:00Z"),
    recipe: { id: 13, name: "Eggs, Bacon; Toast\nwith jam \\ butter", updatedAt: new Date("2026-11-02T00:00:00Z"), ingredients: [] } },
  { id: 103, date: day("2026-11-24"), mealSlot: "LUNCH", customName: "Leftovers", updatedAt: new Date("2026-11-21T09:00:00Z"), recipe: null },
];

function parse(ics: string) {
  return new ICAL.Component(ICAL.parse(ics));
}
function unfold(ics: string): string {
  return ics.replace(/\r\n[ \t]/g, "");
}

async function main() {
  console.log("Tokens:");
  const tokens = Array.from({ length: 2000 }, generateFeedToken);
  check("43 URL-safe characters (32 random bytes)", tokens.every((t) => /^[A-Za-z0-9_-]{43}$/.test(t)), tokens[0]);
  check("no repeats in 2000 tokens", new Set(tokens).size === tokens.length);
  check("hash is 64 hex characters", /^[0-9a-f]{64}$/.test(hashFeedToken(tokens[0])));
  check("hash is not the token", hashFeedToken(tokens[0]) !== tokens[0]);
  eq("feed file parses to its token", parseFeedFile(`${tokens[0]}.ics`), tokens[0]);
  eq("missing .ics is rejected", parseFeedFile(tokens[0]), null);
  eq("short token is rejected", parseFeedFile("abc.ics"), null);
  eq("path characters are rejected", parseFeedFile(`${tokens[0].slice(0, 42)}/.ics`), null);

  console.log("Time zone and range:");
  check("America/Boise is valid", isValidTimeZone("America/Boise"));
  check("made-up zone is invalid", !isValidTimeZone("Mars/Olympus"));
  check("non-string is invalid", !isValidTimeZone(42));
  // 05:00 UTC on the 23rd is still the evening of the 22nd in Boise.
  const w = feedWindow(new Date("2026-11-23T05:00:00Z"), "America/Boise");
  eq("range starts 14 days before the household's today", w.from.toISOString(), "2026-11-08T00:00:00.000Z");
  eq("range ends 60 days after", w.to.toISOString(), "2027-01-21T00:00:00.000Z");
  const tokyo = feedWindow(new Date("2026-11-23T05:00:00Z"), "Asia/Tokyo");
  eq("today follows the household zone", tokyo.from.toISOString(), "2026-11-09T00:00:00.000Z");
  eq("invalid zone falls back to America/Boise", feedWindow(new Date("2026-11-23T05:00:00Z"), "Nope/Nope"), w);

  console.log("Request handling, revocation and 404s:");
  // In-memory stand-in for the Household columns: token hash -> household.
  const store = new Map<string, FeedHousehold>();
  const issue = () => {
    for (const [hash, h] of store) if (h.id === household.id) store.delete(hash);
    const token = generateFeedToken();
    store.set(hashFeedToken(token), household);
    return token;
  };
  const disable = () => { for (const [hash, h] of store) if (h.id === household.id) store.delete(hash); };
  const hits = new Map<string, number>();
  const deps = (limit = 1000): FeedDeps => ({
    findHousehold: async (hash) => store.get(hash) ?? null,
    loadEntries: async (id, from, to) =>
      id === household.id ? entries.filter((e) => e.date >= from && e.date <= to) : [],
    rateLimit: (key) => {
      const n = (hits.get(key) ?? 0) + 1;
      hits.set(key, n);
      return { ok: n <= limit, retryAfter: 60 };
    },
    now: new Date("2026-11-22T18:00:00Z"),
    siteUrl: SITE,
  });

  const first = issue();
  const ok = await handleFeedRequest(`${first}.ics`, null, deps());
  eq("valid token is 200", ok.status, 200);
  eq("content type", ok.headers["Content-Type"], "text/calendar; charset=utf-8");
  check("has an ETag", /^"[A-Za-z0-9_-]+"$/.test(ok.headers.ETag ?? ""), ok.headers.ETag);
  eq("not cacheable by shared caches", ok.headers["Cache-Control"], "private, no-cache");
  eq("no referrer", ok.headers["Referrer-Policy"], "no-referrer");

  const notModified = await handleFeedRequest(`${first}.ics`, ok.headers.ETag, deps());
  eq("matching If-None-Match is 304", notModified.status, 304);
  eq("304 has no body", notModified.body, null);
  eq("weak ETag in a list still matches", etagMatches(`"x", W/${ok.headers.ETag}`, ok.headers.ETag), true);
  eq("other ETag does not match", (await handleFeedRequest(`${first}.ics`, '"stale"', deps())).status, 200);

  const unknown = await handleFeedRequest(`${generateFeedToken()}.ics`, null, deps());
  const malformed = await handleFeedRequest("not-a-token.ics", null, deps());
  const second = issue();
  const revoked = await handleFeedRequest(`${first}.ics`, null, deps());
  eq("unknown token is 404", unknown.status, 404);
  eq("regenerate kills the old token", revoked.status, 404);
  eq("new token works", (await handleFeedRequest(`${second}.ics`, null, deps())).status, 200);
  eq("unknown, malformed and revoked 404s are identical", [unknown, malformed, revoked], [NOT_FOUND, NOT_FOUND, NOT_FOUND]);
  check("404 body names nothing", NOT_FOUND.body === "Not found");
  disable();
  eq("disable kills the token", (await handleFeedRequest(`${second}.ics`, null, deps())).status, 404);

  const third = issue();
  hits.clear();
  for (let i = 0; i < 3; i++) await handleFeedRequest(`${third}.ics`, null, deps(3));
  const limited = await handleFeedRequest(`${third}.ics`, null, deps(3));
  eq("over the per-token limit is 429", limited.status, 429);
  eq("429 has Retry-After", limited.headers["Retry-After"], "60");
  hits.clear();
  const ghost = generateFeedToken();
  for (let i = 0; i < 3; i++) await handleFeedRequest(`${ghost}.ics`, null, deps(3));
  eq("unknown tokens are limited the same way", (await handleFeedRequest(`${ghost}.ics`, null, deps(3))).status, 429);

  console.log("Output (RFC 5545):");
  const ics = buildMealPlanIcs(household, entries, SITE);
  const lines = ics.split("\r\n");
  check("CRLF line endings only", !/[^\r]\n/.test(ics));
  check("every line is at most 75 octets", lines.every((l) => Buffer.byteLength(l, "utf8") <= 75), lines.find((l) => Buffer.byteLength(l) > 75));
  const head = lines.slice(0, lines.indexOf("BEGIN:VEVENT"));
  for (const prop of ["VERSION:2.0", "CALSCALE:GREGORIAN", "PRODID:-//My Lemon Kitchen//Meal Plan//EN", "X-WR-CALNAME:Higginson Meals", "X-WR-TIMEZONE:America/Boise"]) {
    check(`${prop.split(":")[0]} before the first event`, head.includes(prop), head);
  }
  check("DTSTAMP is UTC", /^DTSTAMP:\d{8}T\d{6}Z$/m.test(ics));
  check("LAST-MODIFIED is UTC", /^LAST-MODIFIED:\d{8}T\d{6}Z$/m.test(ics));
  check("all-day DTSTART", ics.includes("DTSTART;VALUE=DATE:20261123"));
  check("raw summary is escaped", unfold(ics).includes("SUMMARY:Breakfast: Eggs\\, Bacon\\; Toast\\nwith jam \\\\ butter"));
  eq("same input gives identical bytes", buildMealPlanIcs(household, entries, SITE), ics);
  eq("entry order doesn't change the bytes", buildMealPlanIcs(household, [...entries].reverse(), SITE), ics);

  console.log("Parser round trip (ical.js):");
  const cal = parse(ics);
  eq("calendar name", cal.getFirstPropertyValue("x-wr-calname"), "Higginson Meals");
  eq("calendar time zone", cal.getFirstPropertyValue("x-wr-timezone"), "America/Boise");
  const events = cal.getAllSubcomponents("vevent");
  eq("one event per entry", events.length, 3);
  const byUid = new Map(events.map((e) => [e.getFirstPropertyValue("uid"), e]));
  const dinner = byUid.get("meal-101@mylemonkitchen.com")!;
  eq("summary", dinner.getFirstPropertyValue("summary"), "Dinner: Lemon Chicken");
  const start = dinner.getFirstPropertyValue("dtstart") as ICAL.Time;
  check("start is a date, not a time", start.isDate);
  eq("start date", start.toString(), "2026-11-23");
  eq("description: ingredients (deduped, capped) and recipe link",
    dinner.getFirstPropertyValue("description"),
    "Ingredients: chicken thighs, lemon, garlic, olive oil, oregano, salt, pepper, butter, and 1 more\nRecipe: https://mylemonkitchen.com/recipes/12");
  eq("last modified is the entry change", (dinner.getFirstPropertyValue("last-modified") as ICAL.Time).toJSDate().toISOString(), "2026-11-20T18:30:00.000Z");
  eq("escaped text parses back to the original",
    byUid.get("meal-102@mylemonkitchen.com")!.getFirstPropertyValue("summary"), "Breakfast: Eggs, Bacon; Toast\nwith jam \\ butter");
  const leftovers = byUid.get("meal-103@mylemonkitchen.com")!;
  eq("free-text meal summary", leftovers.getFirstPropertyValue("summary"), "Lunch: Leftovers");
  eq("free-text meal has no description", leftovers.getFirstPropertyValue("description"), null);

  console.log("UID stability across edits:");
  eq("UID format", eventUid(101), "meal-101@mylemonkitchen.com");
  const moved: FeedEntry[] = entries.map((e) =>
    e.id === 101 ? { ...e, date: day("2026-11-25"), mealSlot: "LUNCH", updatedAt: new Date("2026-11-22T12:00:00Z") } : e
  );
  const after = parse(buildMealPlanIcs(household, moved, SITE)).getAllSubcomponents("vevent");
  const movedEvent = after.find((e) => e.getFirstPropertyValue("uid") === "meal-101@mylemonkitchen.com")!;
  eq("same UIDs after a move", after.map((e) => e.getFirstPropertyValue("uid")).sort(), [...byUid.keys()].sort());
  eq("moved event has the new date", (movedEvent.getFirstPropertyValue("dtstart") as ICAL.Time).toString(), "2026-11-25");
  eq("moved event has the new summary", movedEvent.getFirstPropertyValue("summary"), "Lunch: Lemon Chicken");
  eq("LAST-MODIFIED moves with the edit", (movedEvent.getFirstPropertyValue("last-modified") as ICAL.Time).toJSDate().toISOString(), "2026-11-22T12:00:00.000Z");
  const renamed = entries.map((e) => (e.id === 101 ? { ...e, recipe: { ...lemonChicken, name: "Lemon Herb Chicken", updatedAt: new Date("2026-11-22T13:00:00Z") } } : e));
  const renamedEvent = parse(buildMealPlanIcs(household, renamed, SITE)).getAllSubcomponents("vevent").find((e) => e.getFirstPropertyValue("uid") === "meal-101@mylemonkitchen.com")!;
  eq("recipe rename updates the event", renamedEvent.getFirstPropertyValue("summary"), "Dinner: Lemon Herb Chicken");
  eq("recipe edit counts as a modification", (renamedEvent.getFirstPropertyValue("last-modified") as ICAL.Time).toJSDate().toISOString(), "2026-11-22T13:00:00.000Z");
  check("deleting a meal changes the ETag", etagFor(buildMealPlanIcs(household, entries.slice(1), SITE)) !== etagFor(ics));

  console.log("Escaping and folding edge cases:");
  eq("escape text", escapeIcsText("a,b;c\\d\r\ne\nf"), "a\\,b\\;c\\\\d\\ne\\nf");
  const hostile: FeedHousehold = { ...household, name: "Evil\r\nBEGIN:VEVENT\r\nSUMMARY:Injected, Inc; Ltd" };
  const hostileIcs = buildMealPlanIcs(hostile, [], SITE);
  check("household name can't inject lines", !/^BEGIN:VEVENT/m.test(hostileIcs) && !/^SUMMARY/m.test(hostileIcs), hostileIcs);
  // ical.js keeps calendar-level NAME and X-WR-CALNAME as raw strings, so
  // they're unescaped here by the RFC 5545 TEXT rules.
  const unescapeText = (v: string) => v.replace(/\\([\;,nN])/g, (_, c) => (c === "n" || c === "N" ? "\n" : c));
  const parsed = parse(hostileIcs);
  for (const prop of ["name", "x-wr-calname"]) {
    eq(`${prop} parses back intact`, unescapeText(String(parsed.getFirstPropertyValue(prop))), "Evil\nBEGIN:VEVENT\nSUMMARY:Injected, Inc; Ltd Meals");
  }
  check("empty calendar still has X-WR-TIMEZONE", /^X-WR-TIMEZONE:America\/Boise$/m.test(hostileIcs));
  const longName = "Crème brûlée 🍋 ".repeat(12).trim();
  const longIcs = buildMealPlanIcs(household, [{ ...entries[0], recipe: { ...lemonChicken, name: longName } }], SITE);
  const longLines = longIcs.split("\r\n");
  check("multibyte text folds at 75 octets", longLines.every((l) => Buffer.byteLength(l, "utf8") <= 75));
  check("folding never splits a character", !longIcs.includes("�") && Buffer.from(longIcs, "utf8").toString("utf8") === longIcs);
  eq("folded multibyte text parses back", parse(longIcs).getFirstSubcomponent("vevent")!.getFirstPropertyValue("summary"), `Dinner: ${longName}`);

  console.log(failures ? `\n${failures} check(s) failed` : "\nAll checks passed");
  process.exit(failures ? 1 : 0);
}

main();
