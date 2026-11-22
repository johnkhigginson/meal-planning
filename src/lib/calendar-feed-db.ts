import { prisma } from "@/lib/prisma";
import { generateFeedToken, hashFeedToken, type FeedEntry, type FeedHousehold } from "@/lib/calendar-feed";

// Database side of the household calendar feed. See src/lib/calendar-feed.ts.

export async function findHouseholdByFeedHash(tokenHash: string): Promise<FeedHousehold | null> {
  return prisma.household.findFirst({
    where: { calendarFeedTokenHash: tokenHash },
    select: { id: true, name: true, timeZone: true },
  });
}

// Entries dated from..to inclusive, with what the event text needs.
export async function loadFeedEntries(householdId: number, from: Date, to: Date): Promise<FeedEntry[]> {
  return prisma.mealPlanEntry.findMany({
    where: { mealPlan: { householdId }, date: { gte: from, lte: to } },
    select: {
      id: true,
      date: true,
      mealSlot: true,
      customName: true,
      updatedAt: true,
      recipe: {
        select: {
          id: true,
          name: true,
          updatedAt: true,
          ingredients: { orderBy: { sortOrder: "asc" }, select: { ingredient: { select: { name: true } } } },
        },
      },
    },
    orderBy: [{ date: "asc" }, { id: "asc" }],
  });
}

// Issues a new token, replacing any earlier one, which stops working at once.
// Returns the raw token: it is never stored, so this is the only time it exists.
export async function issueFeedToken(householdId: number): Promise<{ token: string; createdAt: Date }> {
  const token = generateFeedToken();
  const createdAt = new Date();
  await prisma.household.update({
    where: { id: householdId },
    data: { calendarFeedTokenHash: hashFeedToken(token), calendarFeedCreatedAt: createdAt },
  });
  return { token, createdAt };
}

export async function disableFeed(householdId: number): Promise<void> {
  await prisma.household.update({
    where: { id: householdId },
    data: { calendarFeedTokenHash: null, calendarFeedCreatedAt: null },
  });
}
