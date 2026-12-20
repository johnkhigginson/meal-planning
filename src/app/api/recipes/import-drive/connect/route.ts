import { randomBytes } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { DRIVE_STATE_COOKIE, driveBaseUrl, driveRedirectUri, parseReturnTo, readDriveLinkConfig } from "@/lib/drive-connection";

// Start linking Google Drive: send the signed-in user to Google's consent
// screen. Offline access gives us a refresh token; prompt=consent makes Google
// issue one even if the user linked before.
export async function GET(request: NextRequest) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.redirect(new URL("/login", driveBaseUrl(request)));
  const config = readDriveLinkConfig();
  if (!config) return NextResponse.json({ error: "Google Drive linking is not set up" }, { status: 404 });

  const returnTo = parseReturnTo(request.nextUrl.searchParams.get("returnTo"));
  const redirectUri = driveRedirectUri(request);
  const state = randomBytes(24).toString("hex");

  const url = new URL("https://accounts.google.com/o/oauth2/v2/auth");
  url.search = new URLSearchParams({
    client_id: config.clientId,
    redirect_uri: redirectUri,
    response_type: "code",
    scope: "https://www.googleapis.com/auth/drive.file",
    access_type: "offline",
    prompt: "consent",
    include_granted_scopes: "false",
    state,
  }).toString();

  const res = NextResponse.redirect(url);
  res.cookies.set(DRIVE_STATE_COOKIE, `${state}:${user.userId}:${returnTo}`, {
    httpOnly: true,
    sameSite: "lax",
    secure: redirectUri.startsWith("https://"),
    path: "/api/recipes/import-drive",
    maxAge: 10 * 60,
  });
  return res;
}
