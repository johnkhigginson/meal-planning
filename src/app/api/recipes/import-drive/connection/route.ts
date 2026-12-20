import { NextRequest, NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import {
  clearDriveConnection,
  getDriveConnection,
  isSameOrigin,
  readDriveLinkConfig,
  revokeGoogleToken,
} from "@/lib/drive-connection";

// Unlink Google Drive: revoke at Google (best effort), then forget the token.
export async function DELETE(request: NextRequest) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Not authenticated" }, { status: 401 });
  if (!isSameOrigin(request)) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  const config = readDriveLinkConfig();
  if (config) {
    const connection = await getDriveConnection(user.userId, config.authSecret);
    if (connection) await revokeGoogleToken(connection.refreshToken);
  }
  await clearDriveConnection(user.userId);
  return NextResponse.json({ connected: false });
}
