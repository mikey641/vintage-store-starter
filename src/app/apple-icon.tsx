import { ImageResponse } from "next/og";

// iOS home-screen icon. SVG isn't reliably rendered as an
// apple-touch-icon, so generate a real PNG at build time that matches
// the circular "VS" tab favicon (src/app/icon.svg).
export const size = { width: 180, height: 180 };
export const contentType = "image/png";

export default function AppleIcon() {
  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          background: "#000000",
          borderRadius: "50%",
          color: "#FFFFFF",
          fontSize: 59,
          fontWeight: 700,
          letterSpacing: 1,
        }}
      >
        VS
      </div>
    ),
    { ...size }
  );
}
