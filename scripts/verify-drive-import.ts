// Offline checks for Google Drive recipe import: Picker config from the
// environment, file id validation, Drive download paths (Google Doc export,
// direct download, size caps, auth errors) with a fake fetch, and .docx text
// extraction. No DB, network or API key needed.
// Run: npx tsx scripts/verify-drive-import.ts

import { zipSync, strToU8 } from "fflate";
import { readDrivePickerConfig, isDriveFileId, downloadDriveFile, DriveFileError } from "../src/lib/google-drive";
import { docSourceFromFile, docxToText, safeParseRecipes, DOCX_MIME, MAX_DOC_BYTES } from "../src/lib/doc-text";

let failures = 0;
function eq(label: string, actual: unknown, expected: unknown) {
  const ok = JSON.stringify(actual) === JSON.stringify(expected);
  if (!ok) { failures++; console.log(`  ✗ ${label}: got ${JSON.stringify(actual)}, want ${JSON.stringify(expected)}`); }
  else console.log(`  ✓ ${label}`);
}

async function rejects(label: string, p: Promise<unknown>, status: number) {
  try { await p; eq(label, "resolved", `DriveFileError ${status}`); }
  catch (e) { eq(label, e instanceof DriveFileError ? e.status : String(e), status); }
}

// A fake Drive API: routes by URL, records calls.
function fakeDrive(files: Record<string, { name: string; mimeType: string; size?: number; body: string }>, opts: { status?: number } = {}) {
  const calls: string[] = [];
  const fn = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input);
    calls.push(url);
    if ((init?.headers as Record<string, string>)?.Authorization !== "Bearer tok") return new Response("", { status: 401 });
    if (opts.status) return new Response("", { status: opts.status });
    const m = url.match(/\/files\/([^/?]+)(\/export)?/);
    const f = m && files[decodeURIComponent(m[1])];
    if (!f) return new Response("", { status: 404 });
    if (url.includes("fields=")) return Response.json({ name: f.name, mimeType: f.mimeType, size: f.size?.toString() });
    return new Response(f.body);
  }) as typeof fetch;
  return { fn, calls };
}

async function main() {
  console.log("config");
  eq("off when unset", readDrivePickerConfig({}), null);
  eq("off without project number", readDrivePickerConfig({ AUTH_GOOGLE_ID: "c", GOOGLE_PICKER_API_KEY: "k" }), null);
  eq("falls back to sign-in client", readDrivePickerConfig({ AUTH_GOOGLE_ID: "c", GOOGLE_PICKER_API_KEY: "k", GOOGLE_CLOUD_PROJECT_NUMBER: "123" }), { clientId: "c", apiKey: "k", appId: "123" });
  eq("own client wins", readDrivePickerConfig({ AUTH_GOOGLE_ID: "c", GOOGLE_DRIVE_CLIENT_ID: "d", GOOGLE_PICKER_API_KEY: "k", GOOGLE_CLOUD_PROJECT_NUMBER: "123" })?.clientId, "d");

  console.log("file ids");
  eq("normal id", isDriveFileId("1AbC_def-GHIjklmnop"), true);
  eq("path traversal", isDriveFileId("../../about"), false);
  eq("query injection", isDriveFileId("abcdefghij?alt=media"), false);
  eq("non-string", isDriveFileId(42), false);

  console.log("download");
  const drive = fakeDrive({
    GDOC_000001: { name: "Soups", mimeType: "application/vnd.google-apps.document", body: "Tomato soup\n2 cups tomatoes" },
    PDF_0000001: { name: "Pie.pdf", mimeType: "application/pdf", size: 10, body: "%PDF-fake" },
    BIG_0000001: { name: "Huge.pdf", mimeType: "application/pdf", size: MAX_DOC_BYTES + 1, body: "" },
    SHEET_00001: { name: "Budget", mimeType: "application/vnd.google-apps.spreadsheet", body: "" },
  });
  const doc = await downloadDriveFile("GDOC_000001", "tok", drive.fn);
  eq("google doc exported as text", [doc.mimeType, new TextDecoder().decode(doc.bytes)], ["text/plain", "Tomato soup\n2 cups tomatoes"]);
  eq("export url used", drive.calls.some((c) => c.includes("/GDOC_000001/export?mimeType=text%2Fplain")), true);
  const pdf = await downloadDriveFile("PDF_0000001", "tok", drive.fn);
  eq("pdf downloaded as is", [pdf.name, pdf.mimeType], ["Pie.pdf", "application/pdf"]);
  eq("pdf goes inline to Gemini", docSourceFromFile(pdf.name, pdf.mimeType, pdf.bytes).kind, "inline");
  await rejects("too large by metadata", downloadDriveFile("BIG_0000001", "tok", drive.fn), 400);
  await rejects("unsupported type", downloadDriveFile("SHEET_00001", "tok", drive.fn), 415);
  await rejects("missing file", downloadDriveFile("NOPE_000001", "tok", drive.fn), 403);
  await rejects("expired token", downloadDriveFile("PDF_0000001", "bad", drive.fn), 401);
  await rejects("bad id never fetched", downloadDriveFile("../x", "tok", drive.fn), 400);
  await rejects("drive 500", downloadDriveFile("PDF_0000001", "tok", fakeDrive({}, { status: 500 }).fn), 502);

  console.log("docx");
  const xml = `<?xml version="1.0"?><w:document><w:body>
    <w:p><w:r><w:t>Lemon bars</w:t></w:r></w:p>
    <w:p><w:r><w:t xml:space="preserve">1 cup </w:t></w:r><w:r><w:t>flour &amp; salt</w:t></w:r></w:p>
    <w:p><w:r><w:t>Step 1</w:t><w:tab/><w:t>Bake</w:t></w:r></w:p>
  </w:body></w:document>`;
  const docx = zipSync({ "word/document.xml": strToU8(xml), "[Content_Types].xml": strToU8("<Types/>") });
  eq("paragraphs to lines", docxToText(docx), "Lemon bars\n1 cup flour & salt\nStep 1\tBake");
  eq("docx becomes text source", docSourceFromFile("x.docx", DOCX_MIME, docx).kind, "text");
  let threw = "";
  try { docxToText(strToU8("not a zip")); } catch (e) { threw = (e as Error).message; }
  eq("corrupt docx message", threw, "That Word file could not be opened");

  console.log("model output");
  eq("fenced json", safeParseRecipes('```json\n{"recipes":[{"name":"A"}]}\n```')?.recipes.length, 1);
  eq("garbage", safeParseRecipes("nope"), null);
  eq("capped at 50", safeParseRecipes(JSON.stringify({ recipes: Array(80).fill({}) }))?.recipes.length, 50);

  if (failures) { console.log(`\n${failures} check(s) failed`); process.exit(1); }
  console.log("\nAll checks passed");
}

main();
