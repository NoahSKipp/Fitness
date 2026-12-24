import { calculatePlates, type WeightUnit } from "@anvil/shared";

/** Real plate sizes in millimetres: [diameter, thickness]. */
const PLATE_MM: Record<WeightUnit, Record<number, [number, number]>> = {
  kg: { 25: [450, 54], 20: [450, 44], 15: [400, 40], 10: [325, 34], 5: [228, 26], 2.5: [190, 19], 1.25: [160, 15] },
  lb: { 45: [450, 50], 35: [400, 44], 25: [325, 38], 10: [228, 28], 5: [190, 20], 2.5: [160, 15] },
};

/** The barbell as it should look when loaded for this set, plates to scale. */
export function LoadedBar({
  weight,
  unit,
  bar = unit === "lb" ? 45 : 20,
}: {
  weight: number;
  unit: WeightUnit;
  bar?: number;
}) {
  if (!(weight >= bar)) return null;
  const { perSide, remainder } = calculatePlates(weight, bar, unit);
  const plates = perSide.flatMap((p) => Array.from({ length: p.count }, () => p.plate));

  // One side is drawn from the collar outwards and mirrored for the other.
  const collar = 420;
  let x = collar + 20;
  const discs = plates.map((p, i) => {
    const [h, w] = PLATE_MM[unit][p];
    const el = <rect key={i} x={x} y={-h / 2} width={w} height={h} rx={9} className="fill-ink-soft" />;
    x += w + 7;
    return el;
  });
  const end = Math.max(collar + 330, x + 40);
  const side = (
    <>
      <rect x={collar} y={-13} width={end - collar} height={26} rx={5} className="fill-ink-faint" />
      <rect x={collar} y={-32} width={16} height={64} rx={5} className="fill-ink-faint" />
      {discs}
    </>
  );
  const label = plates.length ? `${plates.join(" + ")} per side` : "Empty bar";

  return (
    <figure className="flex flex-col items-center gap-1">
      <svg viewBox={`${-end} -230 ${end * 2} 460`} className="h-20 w-full" role="img" aria-label={`Load ${label}`}>
        <rect x={-collar} y={-8} width={collar * 2} height={16} className="fill-ink-faint" />
        {side}
        <g transform="scale(-1 1)">{side}</g>
      </svg>
      <figcaption className="text-xs text-ink-muted tabular-nums">
        {label}
        {remainder > 0 ? ` (${remainder} ${unit} short)` : ""}
      </figcaption>
    </figure>
  );
}
