import { MAX_DOC_BYTES, DOCX_MIME } from "@/lib/doc-text";

// Google Drive recipe import. The browser signs the user in to Google with the
// drive.file scope and opens the Google Picker; the picked file ids and the
// short-lived access token come here, and the server downloads each file from
// the Drive API. drive.file only reaches files the user picked, and the token
// is never stored.

type Env = Record<string, string | undefined>;

export interface DrivePickerConfig {
  clientId: string;
  apiKey: string;
  appId: string; // Cloud project number; the Picker needs it to grant drive.file access
}

function read(env: Env, name: string): string | undefined {
  const v = env[name]?.trim();
  return v ? v : undefined;
}

// Drive import is offered only when all three values are set. The OAuth client
// defaults to the Google sign-in client.
export function readDrivePickerConfig(env: Env = process.env): DrivePickerConfig | null {
  const clientId = read(env, "GOOGLE_DRIVE_CLIENT_ID") ?? read(env, "AUTH_GOOGLE_ID");
  const apiKey = read(env, "GOOGLE_PICKER_API_KEY");
  const appId = read(env, "GOOGLE_CLOUD_PROJECT_NUMBER");
  if (!clientId || !apiKey || !appId) return null;
  return { clientId, apiKey, appId };
}

export const GOOGLE_DOC_MIME = "application/vnd.google-apps.document";

// What the Picker shows. Google Docs are exported as plain text; the rest are
// downloaded as is.
export const DRIVE_IMPORT_MIME_TYPES = [
  GOOGLE_DOC_MIME,
  "application/pdf",
  DOCX_MIME,
  "text/plain",
  "text/markdown",
];

// How many files one Picker selection may import. Each file is one AI call,
// and the per-minute AI limit defaults to 10.
export const MAX_DRIVE_FILES = 10;

// Drive file ids are URL-safe base64-ish. Anything else never reaches the URL.
export function isDriveFileId(id: unknown): id is string {
  return typeof id === "string" && /^[A-Za-z0-9_-]{10,200}$/.test(id);
}

export function isDriveImportable(mimeType: string, name: string): boolean {
  return DRIVE_IMPORT_MIME_TYPES.includes(mimeType) || /\.(txt|md|markdown|docx|pdf)$/i.test(name);
}

export class DriveFileError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
    this.name = "DriveFileError";
  }
}

export interface DriveFile {
  name: string;
  mimeType: string; // of the bytes returned (text/plain for an exported Google Doc)
  bytes: Uint8Array;
}

const DRIVE_API = "https://www.googleapis.com/drive/v3/files";

type FetchFn = typeof fetch;

async function driveGet(url: string, accessToken: string, fetchFn: FetchFn): Promise<Response> {
  let res: Response;
  try {
    res = await fetchFn(url, { headers: { Authorization: `Bearer ${accessToken}` }, cache: "no-store" });
  } catch {
    throw new DriveFileError("Google Drive could not be reached. Please try again.", 502);
  }
  if (res.status === 401) throw new DriveFileError("Your Google sign-in expired. Choose the files again.", 401);
  if (res.status === 403 || res.status === 404) {
    throw new DriveFileError("That file could not be opened. Pick it again from Google Drive.", 403);
  }
  if (!res.ok) throw new DriveFileError("Google Drive returned an error. Please try again.", 502);
  return res;
}

// Read the body with a hard cap, since an export has no size in its metadata.
async function readCapped(res: Response): Promise<Uint8Array> {
  const declared = Number(res.headers.get("content-length") || 0);
  if (declared > MAX_DOC_BYTES) throw new DriveFileError("That file is too large (max 10MB)", 400);
  const buf = new Uint8Array(await res.arrayBuffer());
  if (buf.byteLength > MAX_DOC_BYTES) throw new DriveFileError("That file is too large (max 10MB)", 400);
  return buf;
}

export async function downloadDriveFile(fileId: string, accessToken: string, fetchFn: FetchFn = fetch): Promise<DriveFile> {
  if (!isDriveFileId(fileId)) throw new DriveFileError("Invalid file", 400);
  const base = `${DRIVE_API}/${encodeURIComponent(fileId)}`;

  const metaRes = await driveGet(`${base}?fields=name,mimeType,size&supportsAllDrives=true`, accessToken, fetchFn);
  const meta = (await metaRes.json()) as { name?: string; mimeType?: string; size?: string };
  const name = meta.name || "Untitled";
  const mimeType = meta.mimeType || "";

  if (!isDriveImportable(mimeType, name)) {
    throw new DriveFileError(`"${name}" is not a Google Doc, PDF, Word or text file`, 415);
  }
  if (Number(meta.size || 0) > MAX_DOC_BYTES) {
    throw new DriveFileError(`"${name}" is too large (max 10MB)`, 400);
  }

  if (mimeType === GOOGLE_DOC_MIME) {
    const res = await driveGet(`${base}/export?mimeType=text%2Fplain`, accessToken, fetchFn);
    return { name, mimeType: "text/plain", bytes: await readCapped(res) };
  }
  const res = await driveGet(`${base}?alt=media&supportsAllDrives=true`, accessToken, fetchFn);
  return { name, mimeType, bytes: await readCapped(res) };
}
