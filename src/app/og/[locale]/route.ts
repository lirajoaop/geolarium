import { notFound } from "next/navigation";
import { renderResultImage } from "@/og/result-image";

export const generateStaticParams = () => [{ locale: "pt" }, { locale: "en" }];

/** The preview image of the site's own pages. */
export async function GET(_: Request, { params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  if (locale !== "pt" && locale !== "en") notFound();
  return renderResultImage(locale);
}
