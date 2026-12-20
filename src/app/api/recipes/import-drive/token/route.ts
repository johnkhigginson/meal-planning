import { NextRequest, NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { checkRateLimit } from "@/lib/rate-limit";
import {
  clearDriveConnection,
  getDriveConnection,
  isSameOrigin,
  readDriveLinkConfig,
  refreshAccessToken,
} from "@/lib/drive-connection";

const NO_STORE = { "Cache-Control": "no-store" };

// A fresh Drive access token for the signed-in user's linked account. The
// refresh token never leaves the server.
export async function POST(request: NextRequest) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Not authenticated" }, { status: 401 });
  if (!isSameOrigin(request)) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  const config = readDriveLinkConfig();
  if (!config) return NextResponse.json({ error: "Google Drive linking is not set up" }, { status: 404 });
  if (!checkRateLimit(`drive-token:${user.userId}`, 30, 60_000).ok) {
    return NextResponse.json({ error: "Too many requests" }, { status: 429 });
  }

  const connection = await getDriveConnection(user.userId, config.authSecret);
  if (!connection) return NextResponse.json({ connected: false }, { headers: NO_STORE });

  const result = await refreshAccessToken(config, connection.refreshToken);
  if (result.kind === "revoked") {
    await clearDriveConnection(user.userId);
    return NextResponse.json({ connected: false }, { headers: NO_STORE });
  }
  if (result.kind === "error") {
    return NextResponse.json({ error: "Google could not be reached. Please try again." }, { status: 502 });
  }
  return NextResponse.json(
    { connected: true, accessToken: result.accessToken, expiresIn: result.expiresIn, email: connection.email },
    { headers: NO_STORE }
  );
}
