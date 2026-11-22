import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireUser } from "@/lib/auth";
import { audit, clientIp } from "@/lib/audit";
import { feedUrl } from "@/lib/calendar-feed";
import { disableFeed, issueFeedToken } from "@/lib/calendar-feed-db";
import { getSiteUrl } from "@/lib/site";

// Household meal plan calendar feed. Any member can see whether it's on; only
// an OWNER can turn it on, regenerate it or turn it off. The feed URL is only
// returned by POST, since the token is stored hashed.

async function loadFeedState(householdId: number) {
  const household = await prisma.household.findUnique({
    where: { id: householdId },
    select: { calendarFeedCreatedAt: true, timeZone: true },
  });
  return { enabled: !!household?.calendarFeedCreatedAt, createdAt: household?.calendarFeedCreatedAt ?? null, timeZone: household?.timeZone };
}

async function requireOwner() {
  const user = await requireUser();
  const row = await prisma.user.findUnique({ where: { id: user.userId }, select: { role: true, name: true } });
  return row?.role === "OWNER" ? { ...user, name: row.name } : null;
}

export async function GET() {
  const { householdId } = await requireUser();
  return NextResponse.json(await loadFeedState(householdId));
}

// Turns the feed on, or regenerates it: the previous URL stops working.
export async function POST(request: NextRequest) {
  const owner = await requireOwner();
  if (!owner) return NextResponse.json({ error: "Only a household owner can manage the calendar feed" }, { status: 403 });

  const before = await loadFeedState(owner.householdId);
  const { token, createdAt } = await issueFeedToken(owner.householdId);
  // The token itself is never logged.
  await audit({
    category: "USER",
    action: before.enabled ? "CALENDAR_FEED_REGENERATED" : "CALENDAR_FEED_ENABLED",
    summary: before.enabled ? "Regenerated the household calendar feed URL" : "Turned on the household calendar feed",
    actorUserId: owner.userId,
    actorName: owner.name,
    householdId: owner.householdId,
    ip: clientIp(request),
  });
  return NextResponse.json(
    { enabled: true, createdAt, url: feedUrl(getSiteUrl(), token) },
    { headers: { "Cache-Control": "no-store" } }
  );
}

export async function DELETE(request: NextRequest) {
  const owner = await requireOwner();
  if (!owner) return NextResponse.json({ error: "Only a household owner can manage the calendar feed" }, { status: 403 });

  await disableFeed(owner.householdId);
  await audit({
    category: "USER",
    action: "CALENDAR_FEED_DISABLED",
    summary: "Turned off the household calendar feed",
    actorUserId: owner.userId,
    actorName: owner.name,
    householdId: owner.householdId,
    ip: clientIp(request),
  });
  return NextResponse.json({ enabled: false, createdAt: null });
}
