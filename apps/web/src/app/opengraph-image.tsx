import { ImageResponse } from "next/og";

export const alt =
  "Era V Studio — One Last Selfie Before The Next Era";
export const size = {
  width: 1200,
  height: 630,
};
export const contentType = "image/png";

export default function OpenGraphImage() {
  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          flexDirection: "column",
          justifyContent: "space-between",
          padding: "64px",
          background:
            "radial-gradient(circle at 82% 20%, rgba(244,63,94,0.34), transparent 46%), radial-gradient(circle at 18% 82%, rgba(245,158,11,0.36), transparent 52%), #09090b",
          color: "#f4f4f6",
          fontFamily: "sans-serif",
        }}
      >
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            fontSize: "22px",
            fontWeight: 700,
            letterSpacing: "0.18em",
            textTransform: "uppercase",
            color: "#f59e0b",
          }}
        >
          <span>ERA V STUDIO</span>
          <span style={{ color: "#f43f5e" }}>CHAPTER V → CHAPTER VI</span>
        </div>

        <div style={{ display: "flex", flexDirection: "column", gap: "18px" }}>
          <div
            style={{
              fontSize: "68px",
              fontWeight: 900,
              lineHeight: 1.02,
              maxWidth: "980px",
              letterSpacing: "0.02em",
            }}
          >
            ONE LAST SELFIE BEFORE THE NEXT ERA
          </div>
          <div
            style={{
              fontSize: "28px",
              color: "#d4d4d8",
              maxWidth: "860px",
            }}
          >
            West Coast Heist farewell squad portraits &amp; 1080p Chapter
            transition clips built for creators.
          </div>
        </div>

        <div
          style={{
            display: "flex",
            gap: "24px",
            fontSize: "22px",
            color: "#e4e4e7",
          }}
        >
          <span>5 HD Portraits (2 Credits)</span>
          <span style={{ color: "#f59e0b" }}>•</span>
          <span>10s Era Transition (6 Credits)</span>
          <span style={{ color: "#f43f5e" }}>•</span>
          <span>30s Cinematic Finale (18 Credits)</span>
        </div>
      </div>
    ),
    {
      ...size,
    }
  );
}
