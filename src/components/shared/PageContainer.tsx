import { cn } from "@/lib/utils";

const widths = {
  wide: "max-w-6xl",
  reading: "max-w-5xl",
  narrow: "max-w-3xl",
} as const;

export function PageContainer({
  width = "wide",
  className,
  children,
}: {
  width?: keyof typeof widths;
  className?: string;
  children: React.ReactNode;
}) {
  return <div className={cn("mx-auto w-full space-y-8", widths[width], className)}>{children}</div>;
}
