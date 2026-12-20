import { unzipSync, strFromU8 } from "fflate";
import { decodeEntities } from "@/lib/text-clean";

// Pure helpers for document import: size limits, file type checks, .docx text
// extraction and parsing the model's JSON. No DB or network, so the verify
// script can run them offline.

export const MAX_DOC_BYTES = 10 * 1024 * 1024;
export const MAX_DOC_TEXT = 200_000;
const MAX_IMPORT_RECIPES = 50;

export const DOCX_MIME = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";

// A document ready for extraction: plain text, or bytes Gemini reads itself (PDF).
export type DocSource = { kind: "text"; text: string } | { kind: "inline"; mimeType: string; data: Uint8Array };

export function isTextFile(name: string, mimeType: string): boolean {
  return mimeType.startsWith("text/") || /\.(txt|md|markdown)$/i.test(name);
}

export function isDocxFile(name: string, mimeType: string): boolean {
  return mimeType === DOCX_MIME || /\.docx$/i.test(name);
}

// Gemini does not read .docx, so pull the paragraph text out of the archive's
// word/document.xml. Paragraphs become lines; tabs and breaks are kept.
export function docxToText(bytes: Uint8Array): string {
  let files: Record<string, Uint8Array>;
  try {
    files = unzipSync(bytes, { filter: (f) => f.name === "word/document.xml" });
  } catch {
    throw new Error("That Word file could not be opened");
  }
  const xml = files["word/document.xml"];
  if (!xml) throw new Error("That Word file has no document text");
  const body = strFromU8(xml);
  const lines: string[] = [];
  for (const para of body.split(/<\/w:p>/)) {
    let line = "";
    const tokens = para.matchAll(/<w:t(?:\s[^>]*)?>([^<]*)<\/w:t>|<w:tab\/>|<w:br\/>/g);
    for (const t of tokens) {
      if (t[1] !== undefined) line += t[1];
      else if (t[0] === "<w:tab/>") line += "\t";
      else line += "\n";
    }
    lines.push(decodeEntities(line));
  }
  return lines.join("\n").replace(/\n{3,}/g, "\n\n").trim();
}

// Choose how a file reaches Gemini. Throws a user-facing message for files
// that cannot be read.
export function docSourceFromFile(name: string, mimeType: string, bytes: Uint8Array): DocSource {
  if (isTextFile(name, mimeType)) return { kind: "text", text: new TextDecoder().decode(bytes) };
  if (isDocxFile(name, mimeType)) return { kind: "text", text: docxToText(bytes) };
  return { kind: "inline", mimeType: mimeType || "application/octet-stream", data: bytes };
}

// Safely parse the model's JSON and cap how many recipes a single import can
// create (defends against malformed output and prompt-injection floods).
/* eslint-disable-next-line @typescript-eslint/no-explicit-any */
export function safeParseRecipes(raw: string): { recipes: any[] } | null {
  let jsonStr = raw.trim();
  if (jsonStr.startsWith("```")) jsonStr = jsonStr.replace(/^```(?:json)?\n?/, "").replace(/\n?```$/, "");
  try {
    const parsed = JSON.parse(jsonStr);
    const recipes = Array.isArray(parsed?.recipes) ? parsed.recipes.slice(0, MAX_IMPORT_RECIPES) : [];
    return { recipes };
  } catch {
    return null;
  }
}

