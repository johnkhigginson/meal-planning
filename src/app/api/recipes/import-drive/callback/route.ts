import { NextRequest, NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import {
  DRIVE_STATE_COOKIE,
  driveBaseUrl,
  driveRedirectUri,
  exchangeAuthCode,
  fetchDriveEmail,
  getDriveConnection,
  parseReturnTo,
  readDriveLinkConfig,
  safeEqual,
  saveDriveConnection,
} from "@/lib/drive-connection";

// Google sends the user back here after consent. The state cookie ties the
// response to the browser (and user) that started it.
export async function GET(request: NextRequest) {
  const base = driveBaseUrl(request);
  const params = request.nextUrl.searchParams;

  const [state = "", cookieUser = "", cookieReturn = ""] = (request.cookies.get(DRIVE_STATE_COOKIE)?.value ?? "").split(":");
  const returnTo = parseReturnTo(cookieReturn);
  const back = (result: "connected" | "cancelled" | "error") => {
    const res = NextResponse.redirect(new URL(`${returnTo}?drive=${result}`, base));
    res.cookies.delete({ name: DRIVE_STATE_COOKIE, path: "/api/recipes/import-drive" });
    return res;
  };

  const user = await getCurrentUser();
  if (!user) return NextResponse.redirect(new URL("/login", base));
  const config = readDriveLinkConfig();
  const givenState = params.get("state") ?? "";
  if (!config || !state || !givenState || !safeEqual(state, givenState) || cookieUser !== String(user.userId)) {
    return back("error");
  }

  if (params.get("error") === "access_denied") return back("cancelled");
  const code = params.get("code");
  if (params.get("error") || !code) return back("error");

  try {
    const tokens = await exchangeAuthCode(config, code, driveRedirectUri(request));
    if (!tokens) return back("error");
    const existing = await getDriveConnection(user.userId, config.authSecret);
    const refreshToken = tokens.refreshToken ?? existing?.refreshToken;
    if (!refreshToken) return back("error");
    const email = (await fetchDriveEmail(tokens.accessToken)) ?? existing?.email ?? null;
    await saveDriveConnection(user.userId, config.authSecret, { refreshToken, email });
  } catch (err) {
    console.error("[drive] link failed", err);
    return back("error");
  }
  return back("connected");
}
