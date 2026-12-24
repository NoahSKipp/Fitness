import { createRoot } from "react-dom/client";
import { flushSync } from "react-dom";
import Body from "react-muscle-highlighter";
import type { MuscleGroup } from "@anvil/shared";
import { buildBodyData } from "../components/workout/MuscleMap";

/** The body map as front and back images, with fixed colours, for drawing on a canvas. */
export async function bodyImages(
  muscles: Partial<Record<MuscleGroup, number>>,
  colors: { strong: string; weak: string; neutral: string; line: string }
): Promise<HTMLImageElement[]> {
  const data = buildBodyData({
    activeMuscles: muscles,
    neutral: colors.neutral,
    shades: { accent: colors.strong, mid: colors.strong, dark: colors.weak, deep: colors.weak },
  });
  // Without hair the back of the head has a hole in it
  data.push({ slug: "hair", styles: { fill: colors.neutral } });
  // Called from an effect, where React would refuse to render right away
  await Promise.resolve();
  const host = document.createElement("div");
  const root = createRoot(host);
  flushSync(() =>
    root.render(
      <>
        {(["front", "back"] as const).map((side) => (
          <Body key={side} data={data} side={side} gender="male" scale={1} border={colors.line} defaultFill={colors.neutral} />
        ))}
      </>
    )
  );
  const sources = [...host.querySelectorAll("svg")].map((svg) => new XMLSerializer().serializeToString(svg));
  root.unmount();
  return Promise.all(
    sources.map(async (src) => {
      const img = new Image();
      img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(src)}`;
      await img.decode();
      return img;
    })
  );
}
