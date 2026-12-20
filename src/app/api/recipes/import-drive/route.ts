import { NextRequest, NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { consumeAiCall, guardAi } from "@/lib/ai";
import { aiErrorResponse, aiNotConfiguredResponse } from "@/lib/ai-errors";
import { docSourceFromFile, type DocSource } from "@/lib/doc-text";
import { DriveFileError, downloadDriveFile, isDriveFileId, readDrivePickerConfig } from "@/lib/google-drive";
import { getDriveConnection, readDriveLinkConfig } from "@/lib/drive-connection";
import { extractRecipes, saveExtractedRecipes } from "@/lib/recipe-doc-import";

// Picker settings for the browser. All three are public values (the OAuth
// client id, a referrer-restricted API key and the project number), but they
// are served only to signed-in users. Read at request time so a deploy can turn
// Drive import on without a rebuild.
export async function GET() {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Not authenticated" }, { status: 401 });
  const config = readDrivePickerConfig();
  if (!config) return NextResponse.json({ enabled: false });
  // serverLinking: the stored-link flow is available (else the browser falls back
  // to Google's sign-in popup). driveConnected/driveEmail describe this user's link.
  const link = readDriveLinkConfig();
  const connection = link ? await getDriveConnection(user.userId, link.authSecret) : null;
  return NextResponse.json({
    enabled: true,
    ...config,
    serverLinking: link !== null,
    driveConnected: connection !== null,
    driveEmail: connection?.email ?? null,
  });
}

// Import the recipes in one picked Drive file. The browser calls this once per
// file so each file gets its own result and a slow file can't time out a batch.
export async function POST(request: NextRequest) {
  if (!readDrivePickerConfig()) {
    return NextResponse.json({ error: "Google Drive import is not set up" }, { status: 404 });
  }
  // Signed in and AI allowed. The daily AI budget is charged only once the
  // file has downloaded, so a bad pick doesn't use it up.
  const guard = await guardAi("ai-doc", { countLater: true });
  if (!guard.ok) return guard.response;
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Not authenticated" }, { status: 401 });

  const body = (await request.json().catch(() => null)) as { fileId?: unknown; accessToken?: unknown } | null;
  const accessToken = typeof body?.accessToken === "string" ? body.accessToken : "";
  if (!isDriveFileId(body?.fileId) || !accessToken || accessToken.length > 4096) {
    return NextResponse.json({ error: "A Drive file and Google sign-in are required" }, { status: 400 });
  }

  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) return aiNotConfiguredResponse("recipes/import-drive", "document");

  let name: string;
  let source: DocSource;
  try {
    const file = await downloadDriveFile(body.fileId, accessToken);
    name = file.name;
    source = docSourceFromFile(file.name, file.mimeType, file.bytes);
  } catch (err) {
    if (err instanceof DriveFileError) return NextResponse.json({ error: err.message }, { status: err.status });
    return NextResponse.json({ error: (err as Error).message || "That file could not be read" }, { status: 400 });
  }
  if (source.kind === "text" && !source.text.trim()) {
    return NextResponse.json({ error: `"${name}" is empty`, name }, { status: 422 });
  }

  const limited = consumeAiCall(guard.userId, guard.isAdmin);
  if (limited) return limited;

  let parsed;
  try {
    parsed = await extractRecipes(apiKey, source);
  } catch (err) {
    return aiErrorResponse("recipes/import-drive", "document", err);
  }
  if (!parsed) {
    return NextResponse.json({ error: `Could not read recipes from "${name}"`, name }, { status: 502 });
  }

  const results = await saveExtractedRecipes(user.householdId, parsed.recipes);
  return NextResponse.json({ name, imported: results.length, recipes: results });
}
