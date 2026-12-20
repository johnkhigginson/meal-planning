import { createCipheriv, createDecipheriv, hkdfSync, randomBytes, timingSafeEqual } from "node:crypto";
import { NextRequest } from "next/server";
import { prisma } from "@/lib/prisma";
import { readDrivePickerConfig } from "@/lib/google-drive";
import { getSiteUrl } from "@/lib/site";

// Persistent Google Drive link. The user authorizes once (server-side OAuth,
// offline access); the refresh token is stored encrypted on the User row and
// exchanged for short-lived access tokens whenever the Picker opens. It is
// independent of how the user signs in, so any Google account can be linked.

type Env = Record<string, string | undefined>;

// ─── Encryption (AES-256-GCM, key derived from AUTH_SECRET) ─────

const VERSION = "v1";
const KDF_INFO = "mlk:google-drive-refresh-token:v1";

function deriveKey(secret: string): Buffer {
  return Buffer.from(hkdfSync("sha256", secret, "", KDF_INFO, 32));
}

function authSecret(env: Env): string | undefined {
  const v = env.AUTH_SECRET?.trim();
  return v ? v : undefined;
}

// "v1.<iv>.<tag>.<ciphertext>", each part base64url.
export function encryptRefreshToken(plain: string, secret: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", deriveKey(secret), iv);
  const data = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return [VERSION, iv.toString("base64url"), tag.toString("base64url"), data.toString("base64url")].join(".");
}

// Null for anything that doesn't decrypt (wrong key, tampering, bad format),
// so a rotated AUTH_SECRET just means "not connected".
export function decryptRefreshToken(stored: string, secret: string): string | null {
  try {
    const [version, iv, tag, data, extra] = stored.split(".");
    if (version !== VERSION || !iv || !tag || !data || extra !== undefined) return null;
    const decipher = createDecipheriv("aes-256-gcm", deriveKey(secret), Buffer.from(iv, "base64url"));
    decipher.setAuthTag(Buffer.from(tag, "base64url"));
    return Buffer.concat([decipher.update(Buffer.from(data, "base64url")), decipher.final()]).toString("utf8");
  } catch {
    return null;
  }
}

// ─── Config ─────────────────────────────────────────────────────

export interface DriveLinkConfig {
  clientId: string;
  clientSecret: string;
  authSecret: string;
}

// Server-side linking needs the Picker settings, the OAuth client's secret and
// AUTH_SECRET. The secret must belong to the client id in use: AUTH_GOOGLE_SECRET
// for AUTH_GOOGLE_ID, or GOOGLE_DRIVE_CLIENT_SECRET for GOOGLE_DRIVE_CLIENT_ID.
export function readDriveLinkConfig(env: Env = process.env): DriveLinkConfig | null {
  const picker = readDrivePickerConfig(env);
  const secret = authSecret(env);
  if (!picker || !secret) return null;
  const driveId = env.GOOGLE_DRIVE_CLIENT_ID?.trim();
  const clientSecret = driveId ? env.GOOGLE_DRIVE_CLIENT_SECRET?.trim() : env.AUTH_GOOGLE_SECRET?.trim();
  if (!clientSecret) return null;
  return { clientId: picker.clientId, clientSecret, authSecret: secret };
}

export const DRIVE_CALLBACK_PATH = "/api/recipes/import-drive/callback";
export const DRIVE_STATE_COOKIE = "mlk_drive_state";
export const DRIVE_RETURN_PATHS = ["/recipes", "/settings"] as const;
export type DriveReturnPath = (typeof DRIVE_RETURN_PATHS)[number];

export function parseReturnTo(value: string | null | undefined): DriveReturnPath {
  return DRIVE_RETURN_PATHS.find((p) => p === value) ?? "/recipes";
}

// The site's public base: the canonical URL, or the request's own origin on
// localhost so local dev works. Used for the OAuth redirect_uri and for the
// redirect back to the app, so both match what Google saw.
//
// Behind a reverse proxy, request.nextUrl is the internal address (for example
// https://localhost:3003), so it can't tell production from local dev. Order:
//   1. a configured public URL (AUTH_URL, NEXTAUTH_URL, NEXT_PUBLIC_APP_URL),
//      ignoring localhost values left in a dev .env
//   2. x-forwarded-proto + x-forwarded-host
//   3. the Host header
//   4. request.nextUrl.origin
// A localhost result from steps 2-4 is local dev and is used as is.
const HOST_RE = /^(?:[A-Za-z0-9.-]+|\[[0-9A-Fa-f:.]+\])(?::\d{1,5})?$/;

function isLocalHost(host: string): boolean {
  const name = host.replace(/:\d+$/, "").replace(/^\[|\]$/g, "").toLowerCase();
  return name === "localhost" || name === "127.0.0.1" || name === "::1" || name === "0.0.0.0";
}

function firstValue(v: string | null | undefined): string {
  return v?.split(",")[0]?.trim() ?? "";
}

function validHost(v: string | null | undefined): string | null {
  const h = firstValue(v);
  return h && HOST_RE.test(h) ? h : null;
}

function validProto(v: string | null | undefined): "http" | "https" | null {
  const p = firstValue(v).toLowerCase();
  return p === "http" || p === "https" ? p : null;
}

function configuredPublicUrl(env: Env): string | null {
  for (const key of ["AUTH_URL", "NEXTAUTH_URL", "NEXT_PUBLIC_APP_URL"]) {
    const raw = env[key]?.trim().replace(/\/+$/, "");
    if (!raw) continue;
    try {
      const u = new URL(raw);
      if ((u.protocol === "http:" || u.protocol === "https:") && !isLocalHost(u.host)) return u.origin;
    } catch {
      // not a URL; try the next variable
    }
  }
  return null;
}

export function driveBaseUrl(request: NextRequest, env: Env = process.env): string {
  const configured = configuredPublicUrl(env);
  if (configured) return configured;

  const h = request.headers;
  const fwdProto = validProto(h.get("x-forwarded-proto"));
  const hostHeader = validHost(h.get("host"));
  const host = validHost(h.get("x-forwarded-host")) ?? hostHeader;
  if (host) {
    // Without x-forwarded-proto, a public host is https; only local dev may be http.
    const proto = fwdProto ?? (isLocalHost(host) ? (request.nextUrl.protocol === "https:" ? "https" : "http") : "https");
    return `${proto}://${host}`;
  }
  const { origin, host: urlHost } = request.nextUrl;
  // Never hand out a localhost origin in production.
  if (isLocalHost(urlHost) && env.NODE_ENV === "production") return getSiteUrl();
  return origin;
}

export function driveRedirectUri(request: NextRequest): string {
  return `${driveBaseUrl(request)}${DRIVE_CALLBACK_PATH}`;
}

// Mutating requests must come from our own pages.
export function isSameOrigin(request: NextRequest): boolean {
  const origin = request.headers.get("origin");
  if (!origin) return false;
  let host: string;
  try {
    host = new URL(origin).host;
  } catch {
    return false;
  }
  const allowed = [
    request.headers.get("host"),
    request.headers.get("x-forwarded-host")?.split(",")[0]?.trim(),
    new URL(getSiteUrl()).host,
  ];
  return allowed.includes(host);
}

export function safeEqual(a: string, b: string): boolean {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

// ─── Google OAuth calls ─────────────────────────────────────────

const TOKEN_URL = "https://oauth2.googleapis.com/token";
const REVOKE_URL = "https://oauth2.googleapis.com/revoke";
const ABOUT_URL = "https://www.googleapis.com/drive/v3/about?fields=user(emailAddress)";

interface TokenBody {
  access_token?: string;
  expires_in?: number;
  refresh_token?: string;
  error?: string;
}

async function postToken(params: Record<string, string>): Promise<{ ok: boolean; body: TokenBody }> {
  const res = await fetch(TOKEN_URL, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams(params),
    cache: "no-store",
  });
  const body = (await res.json().catch(() => ({}))) as TokenBody;
  return { ok: res.ok, body };
}

export async function exchangeAuthCode(config: DriveLinkConfig, code: string, redirectUri: string) {
  const r = await postToken({
    code,
    client_id: config.clientId,
    client_secret: config.clientSecret,
    redirect_uri: redirectUri,
    grant_type: "authorization_code",
  });
  if (!r.ok || !r.body.access_token) return null;
  return {
    accessToken: r.body.access_token,
    expiresIn: r.body.expires_in ?? 3600,
    refreshToken: r.body.refresh_token ?? null,
  };
}

export type RefreshResult =
  | { kind: "ok"; accessToken: string; expiresIn: number }
  | { kind: "revoked" } // invalid_grant: the link is gone
  | { kind: "error" }; // anything else, possibly temporary

export async function refreshAccessToken(config: DriveLinkConfig, refreshToken: string): Promise<RefreshResult> {
  try {
    const r = await postToken({
      refresh_token: refreshToken,
      client_id: config.clientId,
      client_secret: config.clientSecret,
      grant_type: "refresh_token",
    });
    if (r.ok && r.body.access_token) {
      return { kind: "ok", accessToken: r.body.access_token, expiresIn: r.body.expires_in ?? 3600 };
    }
    return r.body.error === "invalid_grant" ? { kind: "revoked" } : { kind: "error" };
  } catch {
    return { kind: "error" };
  }
}

export async function fetchDriveEmail(accessToken: string): Promise<string | null> {
  try {
    const res = await fetch(ABOUT_URL, { headers: { Authorization: `Bearer ${accessToken}` }, cache: "no-store" });
    if (!res.ok) return null;
    const data = (await res.json()) as { user?: { emailAddress?: string } };
    return data.user?.emailAddress?.slice(0, 320) ?? null;
  } catch {
    return null;
  }
}

export async function revokeGoogleToken(token: string): Promise<void> {
  try {
    await fetch(REVOKE_URL, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ token }),
      cache: "no-store",
    });
  } catch {
    // Best effort: the stored copy is cleared either way.
  }
}

// ─── Storage ────────────────────────────────────────────────────

export interface DriveConnection {
  refreshToken: string;
  email: string | null;
}

// The decrypted connection, or null when none is stored or it can't be decrypted.
export async function getDriveConnection(userId: number, secret: string): Promise<DriveConnection | null> {
  const u = await prisma.user.findUnique({
    where: { id: userId },
    select: { googleDriveRefreshToken: true, googleDriveEmail: true },
  });
  if (!u?.googleDriveRefreshToken) return null;
  const refreshToken = decryptRefreshToken(u.googleDriveRefreshToken, secret);
  return refreshToken ? { refreshToken, email: u.googleDriveEmail } : null;
}

export async function saveDriveConnection(
  userId: number,
  secret: string,
  data: { refreshToken: string; email: string | null }
) {
  await prisma.user.update({
    where: { id: userId },
    data: {
      googleDriveRefreshToken: encryptRefreshToken(data.refreshToken, secret),
      googleDriveEmail: data.email,
      googleDriveConnectedAt: new Date(),
    },
  });
}

export async function clearDriveConnection(userId: number) {
  await prisma.user.update({
    where: { id: userId },
    data: { googleDriveRefreshToken: null, googleDriveEmail: null, googleDriveConnectedAt: null },
  });
}
