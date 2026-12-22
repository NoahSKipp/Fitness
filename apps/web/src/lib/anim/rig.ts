/**
 * Original, procedurally drawn exercise demos. A side-view mannequin is driven
 * by keyframed poses; limbs are solved with two-bone IK so hands and feet can be
 * pinned to bars, handles, floors and pedals. Nothing here derives from any
 * third-party image or dataset.
 */

export type Vec = [number, number];

export const FLOOR = 250;
export const L = { trunk: 58, thigh: 52, shin: 52, foot: 20, upper: 40, fore: 38, neck: 8, head: 11 } as const;

/** Angles are degrees. Limb angles: 0 = down, 90 = forward (+x), 180 = up. Trunk: 0 = up, 90 = forward. */
export interface Pose {
  hip: Vec;
  tr: number;
  nk?: number;
  /** Leg: foot target in the scene (IK) ... */
  ankle?: Vec;
  /** ... or explicit thigh / shin angles. */
  th?: number;
  sn?: number;
  ft?: number;
  /** Arm: hand target in the scene (IK), relative to the shoulder (IK), or explicit angles. */
  hand?: Vec;
  handRel?: Vec;
  ua?: number;
  fa?: number;
  /** Far-side limbs; default to the near side. */
  ankle2?: Vec;
  th2?: number;
  sn2?: number;
  hand2?: Vec;
  handRel2?: Vec;
  ua2?: number;
  fa2?: number;
  /** Elbow / knee bend side for IK (+1 / -1). */
  eb?: number;
  kb?: number;
  /** Hold this pose for this many ms before moving on. */
  hold?: number;
  /** Shift the whole figure vertically so the lowest foot point rests on the floor. */
  ground?: boolean;
}

export interface Solved {
  hip: Vec;
  shoulder: Vec;
  neck: Vec;
  head: Vec;
  knee: Vec;
  ankle: Vec;
  toe: Vec;
  elbow: Vec;
  wrist: Vec;
  knee2: Vec;
  ankle2: Vec;
  toe2: Vec;
  elbow2: Vec;
  wrist2: Vec;
}

const rad = (d: number) => (d * Math.PI) / 180;
const add = (a: Vec, b: Vec): Vec => [a[0] + b[0], a[1] + b[1]];
/** Limb direction from an angle where 0 = down and 90 = +x. */
const limb = (deg: number, len: number): Vec => [Math.sin(rad(deg)) * len, Math.cos(rad(deg)) * len];
/** Direction where 0 = up and 90 = +x (trunk, neck). */
const up = (deg: number, len: number): Vec => [Math.sin(rad(deg)) * len, -Math.cos(rad(deg)) * len];

export function ik(a: Vec, target: Vec, l1: number, l2: number, bend: number): { mid: Vec; end: Vec } {
  const dx = target[0] - a[0];
  const dy = target[1] - a[1];
  const raw = Math.hypot(dx, dy) || 0.0001;
  const d = Math.min(Math.max(raw, Math.abs(l1 - l2) + 0.5), l1 + l2 - 0.5);
  const ux = dx / raw;
  const uy = dy / raw;
  const h = (l1 * l1 - l2 * l2 + d * d) / (2 * d);
  const r = Math.sqrt(Math.max(0, l1 * l1 - h * h));
  const mid: Vec = [a[0] + ux * h - uy * r * bend, a[1] + uy * h + ux * r * bend];
  const end: Vec = [a[0] + ux * d, a[1] + uy * d];
  return { mid, end };
}

function solveLeg(
  hip: Vec,
  ankle: Vec | undefined,
  th: number | undefined,
  sn: number | undefined,
  ft: number,
  kb: number
): { knee: Vec; ankle: Vec; toe: Vec } {
  let knee: Vec;
  let an: Vec;
  if (ankle) {
    const r = ik(hip, ankle, L.thigh, L.shin, kb);
    knee = r.mid;
    an = r.end;
  } else {
    knee = add(hip, limb(th ?? 0, L.thigh));
    an = add(knee, limb(sn ?? 0, L.shin));
  }
  const toe = add(an, [Math.cos(rad(ft)) * L.foot, Math.sin(rad(ft)) * L.foot]);
  return { knee, ankle: an, toe };
}

function solveArm(
  shoulder: Vec,
  hand: Vec | undefined,
  handRel: Vec | undefined,
  ua: number | undefined,
  fa: number | undefined,
  eb: number
): { elbow: Vec; wrist: Vec } {
  const target = hand ?? (handRel ? add(shoulder, handRel) : undefined);
  if (target) {
    const r = ik(shoulder, target, L.upper, L.fore, eb);
    return { elbow: r.mid, wrist: r.end };
  }
  const elbow = add(shoulder, limb(ua ?? 0, L.upper));
  return { elbow, wrist: add(elbow, limb(fa ?? 0, L.fore)) };
}

export function solve(p: Pose): Solved {
  const hip = p.hip;
  const shoulder = add(hip, up(p.tr, L.trunk));
  const nkAngle = p.tr + (p.nk ?? 0);
  const neck = add(shoulder, up(nkAngle, L.neck));
  const head = add(shoulder, up(nkAngle, L.neck + L.head));
  const ft = p.ft ?? 0;
  const kb = p.kb ?? -1;
  const eb = p.eb ?? 1;
  const near = solveLeg(hip, p.ankle, p.th, p.sn, ft, kb);
  const far = solveLeg(
    hip,
    p.ankle2 ?? p.ankle,
    p.th2 ?? p.th,
    p.sn2 ?? p.sn,
    ft,
    kb
  );
  const arm = solveArm(shoulder, p.hand, p.handRel, p.ua, p.fa, eb);
  const arm2 = solveArm(
    shoulder,
    p.hand2 ?? p.hand,
    p.handRel2 ?? p.handRel,
    p.ua2 ?? p.ua,
    p.fa2 ?? p.fa,
    eb
  );
  const out: Solved = {
    hip,
    shoulder,
    neck,
    head,
    knee: near.knee,
    ankle: near.ankle,
    toe: near.toe,
    elbow: arm.elbow,
    wrist: arm.wrist,
    knee2: far.knee,
    ankle2: far.ankle,
    toe2: far.toe,
    elbow2: arm2.elbow,
    wrist2: arm2.wrist,
  };
  if (p.ground) {
    const low = Math.max(out.ankle[1] + 4, out.toe[1] + 2, out.ankle2[1] + 4, out.toe2[1] + 2);
    const dy = FLOOR - low;
    for (const k of Object.keys(out) as Array<keyof Solved>) out[k] = [out[k][0], out[k][1] + dy];
  }
  return out;
}

const NUM_KEYS: Array<keyof Pose> = [
  "tr", "nk", "th", "sn", "ft", "ua", "fa", "th2", "sn2", "ua2", "fa2", "eb", "kb",
];
const VEC_KEYS: Array<keyof Pose> = [
  "hip", "ankle", "hand", "handRel", "ankle2", "hand2", "handRel2",
];

const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

export function mixPose(a: Pose, b: Pose, t: number): Pose {
  const out: Record<string, unknown> = {};
  if (a.ground || b.ground) out.ground = true;
  for (const k of NUM_KEYS) {
    const av = a[k] as number | undefined;
    const bv = b[k] as number | undefined;
    if (av === undefined && bv === undefined) continue;
    out[k] = lerp(av ?? (bv as number), bv ?? (av as number), t);
  }
  for (const k of VEC_KEYS) {
    const av = a[k] as Vec | undefined;
    const bv = b[k] as Vec | undefined;
    if (!av && !bv) continue;
    const x = av ?? (bv as Vec);
    const y = bv ?? (av as Vec);
    out[k] = [lerp(x[0], y[0], t), lerp(x[1], y[1], t)] as Vec;
  }
  return out as unknown as Pose;
}

const ease = (t: number) => t * t * (3 - 2 * t);

/** Sample a looping sequence of keyframes at time ms. Keys cycle back to the first. */
export function sample(keys: Pose[], ms: number, moveMs: number): Pose {
  const n = keys.length;
  if (n === 1) return keys[0];
  const spans = keys.map((k) => (k.hold ?? 200) + moveMs);
  const total = spans.reduce((a, b) => a + b, 0);
  let t = ms % total;
  for (let i = 0; i < n; i++) {
    const hold = keys[i].hold ?? 200;
    if (t < hold) return keys[i];
    t -= hold;
    if (t < moveMs) return mixPose(keys[i], keys[(i + 1) % n], ease(t / moveMs));
    t -= moveMs;
  }
  return keys[0];
}
