import { renderResultImage } from "@/og/result-image";

export const alt = "Result of a Geolarium round";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

export default async function Image({ params }: { params: Promise<{ code: string }> }) {
  return renderResultImage("en", (await params).code);
}
