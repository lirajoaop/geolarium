import { ImageResponse } from "next/og";
import { LOGO } from "./logo";

/** The game's icon on a home screen: the globe on the sky, taking this share of the square. */
export function renderAppIcon(size: number, share: number): ImageResponse {
  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          background: "linear-gradient(#8be3e6, #ffe9ac)",
        }}
      >
        {/* eslint-disable-next-line @next/next/no-img-element -- rendered by Satori, not the browser */}
        <img src={LOGO} width={size * share} height={size * share} alt="" />
      </div>
    ),
    { width: size, height: size },
  );
}
