import { GoogleGenAI } from "@google/genai";
import { prisma } from "@/lib/prisma";
import { GEMINI_MODEL } from "@/lib/ai";
import { cleanImportedRecipeText } from "@/lib/text-clean";
import { safeParseRecipes, type DocSource } from "@/lib/doc-text";
import { parseIngredientLines, type ParsedIngredient } from "@/lib/ingredient-parse";

// Turns a document (uploaded file, Google Drive file or pasted text) into
// saved recipes: Gemini extracts the recipes, the ingredient parser maps the
// lines, and each recipe is written to the household. Shared by the upload
// route and the Google Drive route.


const SYSTEM_PROMPT = `You are a recipe extraction assistant. Given a document that contains one or more recipes, extract each recipe as structured data.

Return ONLY valid JSON with this structure (no markdown, no code fences):
{
  "recipes": [
    {
      "name": "Recipe Name",
      "description": "Brief description",
      "servings": 4,
      "prepTimeMinutes": 15,
      "cookTimeMinutes": 30,
      "ingredients": [
        "2 cups all-purpose flour",
        { "text": "1 cup buttermilk", "section": "Biscuit topping" }
      ],
      "instructions": "Step 1. Do this.\\nStep 2. Do that."
    }
  ]
}

Rules:
- Extract ALL recipes found in the document
- Keep ingredient strings exactly as written
- A recipe whose ingredients are split into groups ("For the filling", "Biscuit topping") keeps that grouping: give those lines a "section" with the group's heading. Use a plain string for lines that belong to no group, and never emit a heading as an ingredient of its own.
- Instruction steps that are grouped the same way get a "--- Group name ---" line of their own before the steps in that group, with numbering restarting at 1 inside each group.
- Number each instruction step
- If a field is not found, use null
- For servings, extract the number only
- Separate multiple recipes into separate objects in the array`;

interface RecipeIngredientData {
  ingredientId: number;
  quantity: number;
  unitId: number;
  notes: string;
  optional: boolean;
  section: string | null;
}

// Drop the display-only fields the parser returns, keeping what Prisma writes.
function toIngredientData(parsed: ParsedIngredient[]): RecipeIngredientData[] {
  return parsed.map((p) => ({
    ingredientId: p.ingredientId,
    quantity: p.quantity,
    unitId: p.unitId,
    notes: p.notes,
    optional: p.optional,
    section: p.section,
  }));
}

// Ask Gemini for the recipes in a document. Provider errors propagate so the
// route can map them with aiErrorResponse; null means unreadable output.
/* eslint-disable-next-line @typescript-eslint/no-explicit-any */
export async function extractRecipes(apiKey: string, source: DocSource): Promise<{ recipes: any[] } | null> {
  const ai = new GoogleGenAI({ apiKey });
  const parts =
    source.kind === "text"
      ? [{ text: `Extract all recipes from this text:\n\n${source.text}` }]
      : [
          { inlineData: { mimeType: source.mimeType, data: Buffer.from(source.data).toString("base64") } },
          { text: "Extract all recipes from this document. Return only JSON." },
        ];
  const response = await ai.models.generateContent({
    model: GEMINI_MODEL,
    contents: [{ role: "user", parts }],
    config: { systemInstruction: SYSTEM_PROMPT, maxOutputTokens: 8192 },
  });
  return safeParseRecipes(response.text || "");
}

// Write extracted recipes to the household, parsing ingredient lines.
/* eslint-disable-next-line @typescript-eslint/no-explicit-any */
export async function saveExtractedRecipes(householdId: number, rawRecipes: any[]): Promise<{ id: number; name: string }[]> {
  const results: { id: number; name: string }[] = [];
  for (const raw of rawRecipes) {
    const recipe = cleanImportedRecipeText(raw);
    let ingredients: RecipeIngredientData[] = [];
    if (recipe.ingredients?.length) {
      try {
        ingredients = toIngredientData(await parseIngredientLines(recipe.ingredients));
      } catch {}
    }

    const created = await prisma.recipe.create({
      data: {
        householdId,
        name: recipe.name || "Untitled Recipe",
        description: recipe.description || null,
        instructions: recipe.instructions || "",
        servings: recipe.servings || 4,
        prepTimeMinutes: recipe.prepTimeMinutes || null,
        cookTimeMinutes: recipe.cookTimeMinutes || null,
        sourceType: "PERSONAL",
        ingredients: ingredients.length ? { create: ingredients.map((ing, idx) => ({ ...ing, sortOrder: idx })) } : undefined,
      },
    });
    results.push({ id: created.id, name: created.name });
  }
  return results;
}
