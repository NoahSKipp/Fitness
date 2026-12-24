import type { WeightUnit } from "@anvil/shared";

/** Real plate sizes in millimetres: [diameter, thickness]. */
const PLATE_MM: Record<WeightUnit, Record<number, [number, number]>> = {
  kg: { 25: [450, 54], 20: [450, 44], 15: [400, 40], 10: [325, 34], 5: [228, 26], 2.5: [190, 19], 1.25: [160, 15] },
  lb: { 45: [450, 50], 35: [400, 44], 25: [325, 38], 10: [228, 28], 5: [190, 20], 2.5: [160, 15] },
};

/** A loaded bar with its plates to scale. `plates` is one side, heaviest first. */
export function LoadedBar({ plates, unit }: { plates: number[]; unit: WeightUnit }) {
  // One side is drawn from the collar outwards and mirrored for the other.
  const collar = 420;
  let x = collar + 20;
  const discs = plates.map((p, i) => {
    const [h, w] = PLATE_MM[unit][p] ?? [140, 13];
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

  return (
    <svg viewBox={`${-end} -230 ${end * 2} 460`} className="h-24 w-full" aria-hidden>
      <rect x={-collar} y={-8} width={collar * 2} height={16} className="fill-ink-faint" />
      {side}
      <g transform="scale(-1 1)">{side}</g>
    </svg>
  );
}
