import { notFound } from "next/navigation";
import { renderAppIcon } from "@/og/app-icon";
import { APP_ICONS } from "@/lib/manifest";

export const generateStaticParams = () => APP_ICONS.map(({ file }) => ({ file }));

export async function GET(_: Request, { params }: { params: Promise<{ file: string }> }) {
  const { file } = await params;
  const icon = APP_ICONS.find((one) => one.file === file);
  if (!icon) notFound();
  return renderAppIcon(icon.size, icon.share);
}
