import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireUser } from "@/lib/auth";
import { isValidTimeZone } from "@/lib/calendar-feed";

export async function GET() {
  const { userId } = await requireUser();
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: {
      id: true,
      name: true,
      email: true,
      enabledMealSlots: true,
      hiddenNavItems: true,
      bio: true,
      avatarUrl: true,
      role: true,
      passwordHash: true,
      oauthAccounts: {
        select: { provider: true, email: true, createdAt: true },
        orderBy: { createdAt: "asc" },
      },
      household: {
        select: {
          id: true,
          name: true,
          timeZone: true,
          members: { select: { id: true, name: true, email: true, role: true } },
        },
      },
    },
  });
  if (!user) return NextResponse.json(user);
  // The client only needs to know whether a password exists, never the hash.
  const { passwordHash, ...rest } = user;
  return NextResponse.json({ ...rest, hasPassword: passwordHash !== null });
}

export async function PUT(request: NextRequest) {
  const { userId, householdId } = await requireUser();
  const body = await request.json();

  const data: Record<string, unknown> = {};
  if (body.name) data.name = body.name;
  if (body.enabledMealSlots) data.enabledMealSlots = body.enabledMealSlots;
  if (typeof body.hiddenNavItems === "string") data.hiddenNavItems = body.hiddenNavItems;
  if (typeof body.bio === "string") data.bio = body.bio || null;
  if (typeof body.avatarUrl === "string") data.avatarUrl = body.avatarUrl || null;

  const user = await prisma.user.update({
    where: { id: userId },
    data,
    select: { id: true, name: true, email: true, enabledMealSlots: true, hiddenNavItems: true, bio: true, avatarUrl: true, role: true },
  });

  // Update household name and time zone if provided (owners only). An
  // unrecognized time zone is ignored rather than stored.
  const householdData: { name?: string; timeZone?: string } = {};
  if (body.householdName) householdData.name = body.householdName;
  if (isValidTimeZone(body.householdTimeZone)) householdData.timeZone = body.householdTimeZone;
  if (Object.keys(householdData).length > 0) {
    const currentUser = await prisma.user.findUnique({ where: { id: userId } });
    if (currentUser?.role === "OWNER") {
      await prisma.household.update({
        where: { id: householdId },
        data: householdData,
      });
    }
  }

  return NextResponse.json(user);
}
