import { NextRequest, NextResponse } from "next/server";
import { requireHouseholdId } from "@/lib/auth";
import { guardAi } from "@/lib/ai";
import { aiErrorResponse, aiNotConfiguredResponse } from "@/lib/ai-errors";
import { MAX_DOC_BYTES, MAX_DOC_TEXT, docSourceFromFile, type DocSource } from "@/lib/doc-text";
import { extractRecipes, saveExtractedRecipes } from "@/lib/recipe-doc-import";

export async function POST(request: NextRequest) {
  const householdId = await requireHouseholdId();
  // Signed in, AI allowed on this account, and within the request budget.
  const guard = await guardAi("ai-doc");
  if (!guard.ok) return guard.response;
  const formData = await request.formData();
  const file = formData.get("document") as File | null;
  const text = formData.get("text") as string | null;

  if (file && file.size > MAX_DOC_BYTES) {
    return NextResponse.json({ error: "Document is too large (max 10MB)" }, { status: 400 });
  }
  if (text && text.length > MAX_DOC_TEXT) {
    return NextResponse.json({ error: "Text is too long" }, { status: 400 });
  }

  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    return aiNotConfiguredResponse("recipes/import-doc", "document");
  }

  let source: DocSource;
  if (file) {
    try {
      source = docSourceFromFile(file.name, file.type, new Uint8Array(await file.arrayBuffer()));
    } catch (err) {
      return NextResponse.json({ error: (err as Error).message }, { status: 400 });
    }
  } else if (text) {
    source = { kind: "text", text };
  } else {
    return NextResponse.json({ error: "File or text required" }, { status: 400 });
  }

  let parsed;
  try {
    parsed = await extractRecipes(apiKey, source);
  } catch (err) {
    return aiErrorResponse("recipes/import-doc", "document", err);
  }
  if (!parsed) {
    return NextResponse.json(
      { error: `Could not read recipes from that ${file ? "document" : "text"}` },
      { status: 502 }
    );
  }

  const results = await saveExtractedRecipes(householdId, parsed.recipes);
  return NextResponse.json({ imported: results.length, recipes: results });
}
