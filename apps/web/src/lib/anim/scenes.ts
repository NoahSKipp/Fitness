import { FLOOR, L, solve, type Pose, type Vec } from "./rig";

export type HeldKind = "barbell" | "dumbbell" | "plate" | "kettlebell" | "ez" | "handle" | "bar";

export type Prop =
  | { t: "line"; a: Vec; b: Vec; w?: number }
  | { t: "rect"; x: number; y: number; w: number; h: number; r?: number }
  | { t: "circle"; c: Vec; r: number; fill?: boolean }
  | { t: "cable"; from: Vec }
  | { t: "held"; kind: HeldKind }
  | { t: "pedal"; c: Vec; r: number };

export type Region = "arms" | "trunk" | "legs";

export interface SideAnim {
  view: "side";
  keys: Pose[];
  props: Prop[];
  moveMs?: number;
}

/** Front view: symmetric mannequin; angles are degrees, 0 = hanging straight down, 90 = straight out sideways. */
export interface FrontPose {
  hipY: number;
  /** Upper arm / forearm angle away from the body (0 = down, 90 = out, 180 = overhead). */
  ua: number;
  fa: number;
  /** Shoulder elevation (shrug), px. */
  sh?: number;
  /** Legs: thigh / shin angle away from the midline. */
  th: number;
  sn: number;
  /** Sideways trunk lean in degrees. */
  lean?: number;
  hold?: number;
}

export interface FrontAnim {
  view: "front";
  keys: FrontPose[];
  props: Prop[];
  moveMs?: number;
  held?: HeldKind;
}

export type Anim = SideAnim | FrontAnim;

const toRad = (d: number) => (d * Math.PI) / 180;
export const up = (deg: number, len: number): Vec => [Math.sin(toRad(deg)) * len, -Math.cos(toRad(deg)) * len];

export const STAND: Vec = [170, 245];
export const HIP0: Vec = [170, 141];

/** A pose with the hip placed from a shoulder position (used when hands are pinned to a bar). */
export function fromShoulder(shoulder: Vec, tr: number, rest: Omit<Pose, "hip" | "tr">): Pose {
  const u = up(tr, L.trunk);
  return { hip: [shoulder[0] - u[0], shoulder[1] - u[1]], tr, ...rest };
}

/**
 * Body held in a straight line from the toes, rising toward the head on the right.
 * `shoulderY` is the shoulder height; the body angle is solved numerically.
 */
export function plankPose(shoulderY: number, toe: Vec, hand: Vec | undefined, extra: Partial<Pose> = {}): Pose {
  let lo = 0;
  let hi = 80;
  const ft = 65;
  const ank: Vec = [toe[0] - Math.cos(toRad(ft)) * L.foot, toe[1] - Math.sin(toRad(ft)) * L.foot];
  const body = L.thigh + L.shin;
  let beta = 20;
  for (let i = 0; i < 40; i++) {
    beta = (lo + hi) / 2;
    const hip: Vec = [ank[0] + body * Math.cos(toRad(beta)), ank[1] - body * Math.sin(toRad(beta))];
    const sy = hip[1] - L.trunk * Math.sin(toRad(beta));
    if (sy > shoulderY) lo = beta;
    else hi = beta;
  }
  const hip: Vec = [ank[0] + body * Math.cos(toRad(beta)), ank[1] - body * Math.sin(toRad(beta))];
  return { hip, tr: 90 - beta, th: beta - 90, sn: beta - 90, ft, hand, ...extra };
}

/** Supine with the head to the left and heels on the floor (inverted row). */
export function supineLine(shoulderY: number, heel: Vec, extra: Partial<Pose> = {}): Pose {
  let lo = 0;
  let hi = 60;
  const body = L.thigh + L.shin;
  let beta = 10;
  for (let i = 0; i < 40; i++) {
    beta = (lo + hi) / 2;
    const hip: Vec = [heel[0] - body * Math.cos(toRad(beta)), heel[1] - body * Math.sin(toRad(beta))];
    const sy = hip[1] - L.trunk * Math.sin(toRad(beta));
    if (sy > shoulderY) lo = beta;
    else hi = beta;
  }
  const hip: Vec = [heel[0] - body * Math.cos(toRad(beta)), heel[1] - body * Math.sin(toRad(beta))];
  return { hip, tr: beta - 90, th: 90 - beta, sn: 90 - beta, ft: -10, ...extra };
}

export function shoulderOf(p: Pose): Vec {
  return solve(p).shoulder;
}

export { FLOOR };
