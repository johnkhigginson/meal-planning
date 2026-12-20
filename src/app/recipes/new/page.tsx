import { RecipeForm } from "@/components/recipes/RecipeForm";
import { PageContainer } from "@/components/shared/PageContainer";
import { PageHeader } from "@/components/shared/PageHeader";

interface PageProps {
  searchParams: Promise<{ bookId?: string; start?: string }>;
}

export default async function NewRecipePage({ searchParams }: PageProps) {
  const { bookId, start } = await searchParams;
  const parsedBookId = bookId ? parseInt(bookId, 10) : undefined;
  const validBookId = parsedBookId && !Number.isNaN(parsedBookId) ? parsedBookId : undefined;
  const initialStart = start === "link" || start === "photo" ? start : undefined;

  return (
    <PageContainer width="narrow">
      <PageHeader
        title={validBookId ? "Add recipe to cookbook" : "Add recipe"}
        description="Type it in, paste a link or snap a photo."
        back={{ href: "/recipes", label: "Recipes" }}
      />
      <RecipeForm bookId={validBookId} initialStart={initialStart} />
    </PageContainer>
  );
}
