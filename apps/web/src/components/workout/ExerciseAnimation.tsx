import { useEffect, useMemo, useRef, useState } from "react";
import { Pause, Play } from "lucide-react";
import { FLOOR, L, sample, solve, type Pose, type Solved, type Vec } from "../../lib/anim/rig";
import { animationFor, type ExerciseLike } from "../../lib/anim/classify";
import type { Anim, FrontAnim, FrontPose, HeldKind, Prop, SideAnim } from "../../lib/anim/scenes";
import { cn } from "../ui/primitives";

// ───────────────────────── palette ─────────────────────────

const C = {
  skin: "#d9a782",
  skinFar: "#a87a5c",
  skinHi: "#efc9a8",
  skinLo: "#a8774f",
  shirt: "#2e343e",
  shirtHi: "#4a5260",
  shorts: "#1c1f26",
  shortsFar: "#14161b",
  shoe: "#f1ede7",
  shoeFar: "#b9b2a9",
  sole: "#6f685f",
  hair: "#2b221b",
  line: "#0a0908",
  steel: "#8d95a3",
  steelDark: "#4b515d",
  pad: "#2b2f3a",
  padHi: "#454b5a",
  rubber: "#17181b",
  rubberHi: "#3a3d44",
  accent: "var(--color-accent)",
};

// ───────────────────────── geometry ─────────────────────────

const add = (a: Vec, b: Vec): Vec => [a[0] + b[0], a[1] + b[1]];
const sub = (a: Vec, b: Vec): Vec => [a[0] - b[0], a[1] - b[1]];
const mul = (a: Vec, k: number): Vec => [a[0] * k, a[1] * k];
const mix = (a: Vec, b: Vec, t: number): Vec => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
const unit = (a: Vec): Vec => {
  const l = Math.hypot(a[0], a[1]) || 1;
  return [a[0] / l, a[1] / l];
};
const f1 = (n: number) => n.toFixed(1);
const P = (v: Vec) => `${f1(v[0])} ${f1(v[1])}`;
/** Front (anterior) normal of a limb running proximal → distal when the body faces +x. */
const frontOf = (a: Vec, b: Vec): Vec => {
  const d = unit(sub(b, a));
  return [d[1], -d[0]];
};
const LIGHT = unit([-0.45, -0.9]);

/** Tapered limb outline with separate bulge on the front and back sides. */
function limbPath(a: Vec, b: Vec, r1: number, r2: number, n: Vec, bf: number, bb: number): string {
  const mid = mix(a, b, 0.5);
  const rm = (r1 + r2) / 2;
  const cf = add(mid, mul(n, rm + 2 * bf));
  const cb = sub(mid, mul(n, rm + 2 * bb));
  const pf1 = add(a, mul(n, r1));
  const pf2 = add(b, mul(n, r2));
  const pb1 = sub(a, mul(n, r1));
  const pb2 = sub(b, mul(n, r2));
  return `M${P(pf1)} Q${P(cf)} ${P(pf2)} L${P(pb2)} Q${P(cb)} ${P(pb1)}Z`;
}

interface LimbProps {
  a: Vec;
  b: Vec;
  r1: number;
  r2: number;
  fill: string;
  bf?: number;
  bb?: number;
  hi?: string;
  shade?: string;
  outline?: boolean;
  /** Forces the front normal (otherwise derived from a → b). */
  n?: Vec;
}

function Limb({ a, b, r1, r2, fill, bf = 0, bb = 0, hi, shade, outline = true, n }: LimbProps) {
  const nn = n ?? frontOf(a, b);
  const d = limbPath(a, b, r1, r2, nn, bf, bb);
  const lightSide = nn[0] * LIGHT[0] + nn[1] * LIGHT[1] >= 0 ? 1 : -1;
  const shift = (k: number): [Vec, Vec] => [add(a, mul(nn, lightSide * r1 * k)), add(b, mul(nn, lightSide * r2 * k))];
  const [ha, hb] = shift(0.42);
  const [sa, sb] = shift(-0.5);
  return (
    <g>
      {outline && (
        <g fill={C.line} stroke={C.line} strokeWidth={3.2} strokeLinejoin="round">
          <path d={d} />
          <circle cx={a[0]} cy={a[1]} r={r1} />
          <circle cx={b[0]} cy={b[1]} r={r2} />
        </g>
      )}
      <g fill={fill}>
        <path d={d} />
        <circle cx={a[0]} cy={a[1]} r={r1} />
        <circle cx={b[0]} cy={b[1]} r={r2} />
      </g>
      {shade && <path d={limbPath(sa, sb, r1 * 0.45, r2 * 0.45, nn, 0, 0)} fill={shade} opacity={0.5} />}
      {hi && <path d={limbPath(ha, hb, r1 * 0.32, r2 * 0.32, nn, 0, 0)} fill={hi} opacity={0.45} />}
    </g>
  );
}

// ───────────────────────── muscle highlight ─────────────────────────

type Muscle = string | null | undefined;

interface Pieces {
  shoulder: Vec;
  hip: Vec;
  elbow: Vec;
  wrist: Vec;
  knee: Vec;
  ankle: Vec;
  head: Vec;
}

const LIMB_MUSCLES = new Set([
  "quads", "hamstrings", "calves", "adductors", "abductors", "biceps", "triceps", "forearms", "shoulders", "glutes",
]);

function MuscleGlow({ muscle, p, limbs }: { muscle: Muscle; p: Pieces; limbs: boolean }) {
  const isLimb = LIMB_MUSCLES.has(muscle ?? "");
  if (limbs !== isLimb && muscle !== "full_body") return null;
  const nT = frontOf(p.shoulder, p.hip);
  const nA = frontOf(p.shoulder, p.elbow);
  const nF = frontOf(p.elbow, p.wrist);
  const nL = frontOf(p.hip, p.knee);
  const nS = frontOf(p.knee, p.ankle);
  const seg = (a: Vec, b: Vec, t1: number, t2: number, n: Vec, off: number, r: number) => {
    const A = add(mix(a, b, t1), mul(n, off));
    const B = add(mix(a, b, t2), mul(n, off));
    return (
      <g fill={C.accent} opacity={0.8}>
        <path d={limbPath(A, B, r, r * 0.92, n, 0, 0)} />
        <circle cx={A[0]} cy={A[1]} r={r} />
        <circle cx={B[0]} cy={B[1]} r={r * 0.92} />
      </g>
    );
  };
  switch (muscle) {
    case "chest":
      return seg(p.shoulder, p.hip, 0.1, 0.42, nT, 9, 6.5);
    case "abs":
      return seg(p.shoulder, p.hip, 0.5, 0.92, nT, 9.5, 6);
    case "obliques":
      return seg(p.shoulder, p.hip, 0.5, 0.92, nT, 2, 5);
    case "upper_back":
      return seg(p.shoulder, p.hip, 0.05, 0.4, nT, -10, 6);
    case "lats":
      return seg(p.shoulder, p.hip, 0.25, 0.7, nT, -9, 6.5);
    case "traps":
      return seg(p.shoulder, p.head, 0.0, 0.55, nT, -3, 6);
    case "lower_back":
      return seg(p.shoulder, p.hip, 0.62, 1, nT, -9, 5.5);
    case "shoulders":
      return <circle cx={p.shoulder[0] + nA[0] * 2} cy={p.shoulder[1] + nA[1] * 2} r={9} fill={C.accent} opacity={0.8} />;
    case "biceps":
      return seg(p.shoulder, p.elbow, 0.2, 0.85, nA, 3, 5);
    case "triceps":
      return seg(p.shoulder, p.elbow, 0.2, 0.85, nA, -3, 5);
    case "forearms":
      return seg(p.elbow, p.wrist, 0.1, 0.9, nF, 0, 4.4);
    case "quads":
      return seg(p.hip, p.knee, 0.2, 0.95, nL, 3.5, 7);
    case "hamstrings":
      return seg(p.hip, p.knee, 0.15, 0.9, nL, -3.5, 7);
    case "glutes":
      return <circle cx={p.hip[0] - nT[0] * 6} cy={p.hip[1] - nT[1] * 6} r={12} fill={C.accent} opacity={0.8} />;
    case "calves":
      return seg(p.knee, p.ankle, 0.1, 0.6, nS, -3.5, 5.4);
    case "adductors":
    case "abductors":
      return seg(p.hip, p.knee, 0.1, 0.7, nL, 0, 7);
    case "full_body":
      return limbs ? seg(p.hip, p.knee, 0.2, 0.9, nL, 0, 7) : seg(p.shoulder, p.hip, 0.1, 0.8, nT, 4, 8);
    default:
      return null;
  }
}

// ───────────────────────── equipment ─────────────────────────

function Steel({ a, b, w = 4 }: { a: Vec; b: Vec; w?: number }) {
  return (
    <g strokeLinecap="round">
      <line x1={a[0]} y1={a[1]} x2={b[0]} y2={b[1]} stroke={C.line} strokeWidth={w + 2.4} />
      <line x1={a[0]} y1={a[1]} x2={b[0]} y2={b[1]} stroke={C.steelDark} strokeWidth={w} />
      <line x1={a[0] - 0.6} y1={a[1] - 0.6} x2={b[0] - 0.6} y2={b[1] - 0.6} stroke={C.steel} strokeWidth={Math.max(1, w * 0.3)} opacity={0.6} />
    </g>
  );
}

function PadRect({ x, y, w, h, r = 3 }: { x: number; y: number; w: number; h: number; r?: number }) {
  return (
    <g>
      <rect x={x} y={y} width={w} height={h} rx={r} fill={C.pad} stroke={C.line} strokeWidth={2} />
      <rect x={x + 2} y={y + 1.5} width={Math.max(0, w - 4)} height={Math.max(1, Math.min(2.5, h / 3))} rx={1} fill={C.padHi} opacity={0.8} />
    </g>
  );
}

function Plate({ at, r }: { at: Vec; r: number }) {
  const [x, y] = at;
  return (
    <g>
      <circle cx={x + 2.2} cy={y + 1.8} r={r} fill="#0c0c0e" />
      <circle cx={x} cy={y} r={r} fill={C.rubber} stroke={C.line} strokeWidth={1.5} />
      <circle cx={x} cy={y} r={r * 0.78} fill="none" stroke={C.rubberHi} strokeWidth={1.4} />
      <circle cx={x} cy={y} r={r * 0.4} fill="none" stroke="#6a6f7a" strokeWidth={1} />
      <circle cx={x} cy={y} r={3.2} fill={C.steel} stroke={C.line} strokeWidth={1} />
      <path
        d={`M${f1(x - r * 0.7)} ${f1(y - r * 0.5)} A${f1(r * 0.85)} ${f1(r * 0.85)} 0 0 1 ${f1(x - r * 0.1)} ${f1(y - r * 0.85)}`}
        fill="none"
        stroke="#fff"
        strokeOpacity={0.18}
        strokeWidth={1.6}
        strokeLinecap="round"
      />
    </g>
  );
}

function Held({ kind, at }: { kind: HeldKind; at: Vec }) {
  const [x, y] = at;
  switch (kind) {
    case "barbell":
      return <Plate at={at} r={14} />;
    case "ez":
      return <Plate at={at} r={11} />;
    case "plate":
      return (
        <g>
          <circle cx={x} cy={y} r={13} fill={C.rubber} stroke={C.line} strokeWidth={1.5} />
          <circle cx={x} cy={y} r={9.5} fill="#2a2c32" stroke={C.rubberHi} strokeWidth={1.2} />
          <circle cx={x} cy={y} r={3.6} fill={C.line} />
        </g>
      );
    case "dumbbell": {
      const pts = Array.from({ length: 6 }, (_, i) => {
        const a = (Math.PI / 3) * i + Math.PI / 6;
        return `${f1(x + Math.cos(a) * 9.5)},${f1(y + Math.sin(a) * 9.5)}`;
      }).join(" ");
      return (
        <g>
          <polygon points={pts} fill={C.rubber} stroke={C.line} strokeWidth={1.6} strokeLinejoin="round" />
          <polygon
            points={pts}
            fill="none"
            stroke={C.rubberHi}
            strokeWidth={1}
            transform={`translate(${x} ${y}) scale(0.7) translate(${-x} ${-y})`}
          />
          <circle cx={x} cy={y} r={2.4} fill={C.steel} />
        </g>
      );
    }
    case "kettlebell": {
      const handle = `M${f1(x - 7)} ${f1(y + 4)} Q${f1(x)} ${f1(y - 9)} ${f1(x + 7)} ${f1(y + 4)}`;
      return (
        <g>
          <circle cx={x} cy={y + 13} r={12} fill="#26272c" stroke={C.line} strokeWidth={1.6} />
          <path d={handle} fill="none" stroke={C.line} strokeWidth={6} strokeLinecap="round" />
          <path d={handle} fill="none" stroke="#3b3d44" strokeWidth={3.4} strokeLinecap="round" />
          <path d={`M${f1(x - 8)} ${f1(y + 9)} A12 12 0 0 1 ${f1(x - 3)} ${f1(y + 4)}`} fill="none" stroke="#fff" strokeOpacity={0.16} strokeWidth={2} strokeLinecap="round" />
        </g>
      );
    }
    case "bar":
      return <circle cx={x} cy={y} r={4} fill={C.steel} stroke={C.line} strokeWidth={1.2} />;
    default:
      return (
        <g>
          <circle cx={x} cy={y} r={5} fill={C.steelDark} stroke={C.line} strokeWidth={1.4} />
          <circle cx={x} cy={y} r={1.8} fill={C.steel} />
        </g>
      );
  }
}

function Props({ props, s }: { props: Prop[]; s?: Solved }) {
  return (
    <>
      {props.map((p, i) => {
        switch (p.t) {
          case "line":
            return <Steel key={i} a={p.a} b={p.b} w={p.w ?? 4} />;
          case "rect":
            return <PadRect key={i} x={p.x} y={p.y} w={p.w} h={p.h} r={p.r} />;
          case "circle":
            return (
              <g key={i}>
                <circle cx={p.c[0]} cy={p.c[1]} r={p.r} fill="none" stroke={C.line} strokeWidth={5.4} />
                <circle cx={p.c[0]} cy={p.c[1]} r={p.r} fill={p.fill ? C.steelDark : "none"} stroke={C.steel} strokeWidth={3} />
              </g>
            );
          case "cable":
            return s ? (
              <g key={i}>
                <line x1={p.from[0]} y1={p.from[1]} x2={s.wrist[0]} y2={s.wrist[1]} stroke={C.line} strokeWidth={3.2} strokeLinecap="round" />
                <line x1={p.from[0]} y1={p.from[1]} x2={s.wrist[0]} y2={s.wrist[1]} stroke="#b4bbc7" strokeWidth={1.6} strokeLinecap="round" />
                <circle cx={p.from[0]} cy={p.from[1]} r={6} fill={C.steelDark} stroke={C.line} strokeWidth={1.8} />
                <circle cx={p.from[0]} cy={p.from[1]} r={2} fill={C.steel} />
              </g>
            ) : null;
          default:
            return null;
        }
      })}
    </>
  );
}

// ───────────────────────── side figure ─────────────────────────

function Shoe({ ankle, toe, far }: { ankle: Vec; toe: Vec; far?: boolean }) {
  const n = frontOf(ankle, toe);
  const d = unit(sub(toe, ankle));
  const heel = sub(ankle, mul(d, 4));
  return (
    <g>
      <Limb a={heel} b={add(toe, mul(d, 1))} r1={5.4} r2={4.4} fill={far ? C.shoeFar : C.shoe} bf={1.4} bb={0.8} n={n} />
      <line
        x1={heel[0] - n[0] * 5.2}
        y1={heel[1] - n[1] * 5.2}
        x2={toe[0] + d[0] - n[0] * 4.6}
        y2={toe[1] + d[1] - n[1] * 4.6}
        stroke={C.sole}
        strokeWidth={2.2}
        strokeLinecap="round"
      />
    </g>
  );
}

function Head({ s }: { s: Solved }) {
  const dUp = unit(sub(s.head, s.neck));
  const face: Vec = [-dUp[1], dUp[0]];
  const h = s.head;
  const hairC = add(add(h, mul(face, -2.4)), mul(dUp, 1.4));
  const faceC = add(add(h, mul(face, 0.9)), mul(dUp, -0.6));
  const nose = add(add(h, mul(face, 10.2)), mul(dUp, -1));
  const eye = add(add(h, mul(face, 5.4)), mul(dUp, 1.8));
  const ear = add(add(h, mul(face, -2.6)), mul(dUp, -0.6));
  return (
    <g>
      <circle cx={hairC[0]} cy={hairC[1]} r={11.6} fill={C.line} />
      <circle cx={hairC[0]} cy={hairC[1]} r={10.8} fill={C.hair} />
      <circle cx={faceC[0]} cy={faceC[1]} r={10.4} fill={C.line} />
      <circle cx={nose[0]} cy={nose[1]} r={2.9} fill={C.line} />
      <circle cx={faceC[0]} cy={faceC[1]} r={9.4} fill={C.skin} />
      <circle cx={nose[0]} cy={nose[1]} r={2} fill={C.skin} />
      <circle cx={ear[0]} cy={ear[1]} r={2.6} fill={C.skinLo} />
      <circle cx={eye[0]} cy={eye[1]} r={1.15} fill={C.line} />
    </g>
  );
}

function LegSide({ hip, knee, ankle, toe, far }: { hip: Vec; knee: Vec; ankle: Vec; toe: Vec; far: boolean }) {
  const skin = far ? C.skinFar : C.skin;
  const shorts = far ? C.shortsFar : C.shorts;
  const cut = mix(hip, knee, 0.55);
  return (
    <g>
      <Shoe ankle={ankle} toe={toe} far={far} />
      <Limb a={knee} b={ankle} r1={6.6} r2={4.4} fill={skin} bb={3.2} bf={0.8} hi={far ? undefined : C.skinHi} shade={far ? undefined : C.skinLo} />
      <Limb a={hip} b={knee} r1={10.4} r2={7} fill={skin} bf={2.4} bb={2.2} hi={far ? undefined : C.skinHi} shade={far ? undefined : C.skinLo} />
      <Limb a={hip} b={cut} r1={11} r2={9.6} fill={shorts} bf={2.4} bb={2.6} outline={false} />
    </g>
  );
}

function ArmSide({ shoulder, elbow, wrist, far }: { shoulder: Vec; elbow: Vec; wrist: Vec; far: boolean }) {
  const skin = far ? C.skinFar : C.skin;
  return (
    <g>
      <Limb a={elbow} b={wrist} r1={4.9} r2={3.5} fill={skin} bf={1.6} bb={0.6} hi={far ? undefined : C.skinHi} shade={far ? undefined : C.skinLo} />
      <Limb a={shoulder} b={elbow} r1={6.6} r2={5} fill={skin} bf={2.2} bb={1.6} hi={far ? undefined : C.skinHi} shade={far ? undefined : C.skinLo} />
      <circle cx={shoulder[0]} cy={shoulder[1]} r={7.4} fill={skin} />
    </g>
  );
}

function SideScene({ anim, pose, muscle }: { anim: SideAnim; pose: Pose; muscle: Muscle }) {
  const s = useMemo(() => solve(pose), [pose]);
  const pieces: Pieces = {
    shoulder: s.shoulder,
    hip: s.hip,
    elbow: s.elbow,
    wrist: s.wrist,
    knee: s.knee,
    ankle: s.ankle,
    head: s.head,
  };
  const statics = anim.props.filter((p) => p.t !== "held" && p.t !== "cable");
  const cables = anim.props.filter((p) => p.t === "cable");
  const heldProps = anim.props.filter((p): p is Extract<Prop, { t: "held" }> => p.t === "held");
  const xs = [s.ankle[0], s.ankle2[0], s.toe[0], s.hip[0]];
  const shadowX = (Math.min(...xs) + Math.max(...xs)) / 2;
  const shadowW = Math.max(44, (Math.max(...xs) - Math.min(...xs)) / 2 + 26);
  return (
    <>
      <ellipse cx={shadowX} cy={FLOOR + 5} rx={shadowW} ry={5} fill="#000" opacity={0.45} />
      <Props props={statics} />
      <Props props={cables} s={s} />
      {/* far side */}
      <ArmSide shoulder={s.shoulder} elbow={s.elbow2} wrist={s.wrist2} far />
      <LegSide hip={s.hip} knee={s.knee2} ankle={s.ankle2} toe={s.toe2} far />
      <circle cx={s.wrist2[0]} cy={s.wrist2[1]} r={4.3} fill={C.skinFar} stroke={C.line} strokeWidth={1.4} />
      {/* torso */}
      <Limb a={s.shoulder} b={s.neck} r1={5.6} r2={4.6} fill={C.skin} />
      <Limb a={s.shoulder} b={s.hip} r1={14.6} r2={13} fill={C.shirt} bf={4.4} bb={3.4} hi={C.shirtHi} />
      <Limb a={s.hip} b={mix(s.hip, s.shoulder, 0.22)} r1={13.4} r2={13.4} fill={C.shorts} bf={0.6} bb={3.2} outline={false} />
      <MuscleGlow muscle={muscle} p={pieces} limbs={false} />
      <Head s={s} />
      {/* near side */}
      <LegSide hip={s.hip} knee={s.knee} ankle={s.ankle} toe={s.toe} far={false} />
      <ArmSide shoulder={s.shoulder} elbow={s.elbow} wrist={s.wrist} far={false} />
      <MuscleGlow muscle={muscle} p={pieces} limbs />
      {heldProps.map((h, i) => (
        <Held key={i} kind={h.kind} at={s.wrist} />
      ))}
      <circle cx={s.wrist[0]} cy={s.wrist[1]} r={4.8} fill={C.skin} stroke={C.line} strokeWidth={1.4} />
    </>
  );
}

// ───────────────────────── front figure ─────────────────────────

interface FrontSolved {
  hipY: number;
  sh: Vec[];
  el: Vec[];
  wr: Vec[];
  kn: Vec[];
  an: Vec[];
  head: Vec;
  neckBase: Vec;
  hips: Vec[];
}

const CX = 180;

function solveFront(p: FrontPose): FrontSolved {
  const lean = ((p.lean ?? 0) * Math.PI) / 180;
  const shY = p.hipY - L.trunk * Math.cos(lean) + (p.sh ?? 0);
  const shX = Math.sin(lean) * L.trunk;
  const rad = (d: number) => (d * Math.PI) / 180;
  const sides = [-1, 1];
  const hips: Vec[] = sides.map((d) => [CX + d * 8, p.hipY]);
  const sh: Vec[] = sides.map((d) => [CX + shX + d * 22, shY + 2]);
  const el: Vec[] = sh.map((s, i) => [s[0] + sides[i] * Math.sin(rad(p.ua)) * L.upper, s[1] + Math.cos(rad(p.ua)) * L.upper]);
  const wr: Vec[] = el.map((e, i) => [e[0] + sides[i] * Math.sin(rad(p.fa)) * L.fore, e[1] + Math.cos(rad(p.fa)) * L.fore]);
  const kn: Vec[] = hips.map((h, i) => [h[0] + sides[i] * Math.sin(rad(p.th)) * L.thigh, h[1] + Math.cos(rad(p.th)) * L.thigh]);
  const an: Vec[] = kn.map((k, i) => [k[0] + sides[i] * Math.sin(rad(p.sn)) * L.shin, k[1] + Math.cos(rad(p.sn)) * L.shin]);
  const neckBase: Vec = [CX + shX, shY];
  return { hipY: p.hipY, sh, el, wr, kn, an, head: [CX + shX, shY - L.neck - L.head - 1], neckBase, hips };
}

function FrontHead({ at }: { at: Vec }) {
  const [x, y] = at;
  return (
    <g>
      <circle cx={x} cy={y} r={11.6} fill={C.line} />
      <circle cx={x} cy={y} r={10.6} fill={C.skin} />
      <path
        d={`M${f1(x - 10.6)} ${f1(y - 1)} A10.6 10.6 0 0 1 ${f1(x + 10.6)} ${f1(y - 1)} Q${f1(x)} ${f1(y - 6)} ${f1(x - 10.6)} ${f1(y - 1)}Z`}
        fill={C.hair}
      />
      <circle cx={x - 3.8} cy={y + 1.6} r={1.2} fill={C.line} />
      <circle cx={x + 3.8} cy={y + 1.6} r={1.2} fill={C.line} />
      <path d={`M${f1(x - 3)} ${f1(y + 6.2)} Q${f1(x)} ${f1(y + 7.8)} ${f1(x + 3)} ${f1(y + 6.2)}`} fill="none" stroke={C.skinLo} strokeWidth={1.2} strokeLinecap="round" />
    </g>
  );
}

function FrontScene({ anim, pose, muscle }: { anim: FrontAnim; pose: FrontPose; muscle: Muscle }) {
  const f = useMemo(() => solveFront(pose), [pose]);
  const lowest = Math.max(f.an[0][1], f.an[1][1]);
  const dy = FLOOR - 3 - lowest;
  const glow = (on: boolean, fallback: string) => (on ? C.accent : fallback);
  const m = muscle ?? "";
  const armOn = ["biceps", "triceps", "forearms"].includes(m);
  const legOn = ["quads", "hamstrings", "glutes", "calves", "adductors", "abductors"].includes(m);
  const delt = m === "shoulders";
  const trunkOn = ["chest", "abs", "obliques", "upper_back", "lats", "traps", "lower_back", "full_body"].includes(m);
  const nx = f.neckBase[0];
  const torsoPath = `M${P([nx - 22, f.neckBase[1] + 1])} L${P([nx + 22, f.neckBase[1] + 1])} L${P([CX + 14, f.hipY + 6])} L${P([CX - 14, f.hipY + 6])}Z`;
  return (
    <g transform={`translate(0 ${dy})`}>
      <ellipse cx={CX} cy={FLOOR + 5 - dy} rx={46} ry={5} fill="#000" opacity={0.45} />
      <Props props={anim.props} />
      {[0, 1].map((i) => {
        const d = i === 0 ? -1 : 1;
        const sideN: Vec = [d, 0];
        const cut = mix(f.hips[i], f.kn[i], 0.5);
        return (
          <g key={`leg${i}`}>
            <Limb a={f.kn[i]} b={f.an[i]} r1={6.4} r2={4.4} fill={glow(legOn, C.skin)} bf={2} bb={2} n={sideN} hi={C.skinHi} />
            <Limb a={f.hips[i]} b={f.kn[i]} r1={9.8} r2={7} fill={glow(legOn, C.skin)} bf={2} bb={2} n={sideN} hi={C.skinHi} />
            <Limb a={f.hips[i]} b={cut} r1={10.6} r2={9.2} fill={C.shorts} outline={false} n={sideN} />
            <Limb a={f.an[i]} b={[f.an[i][0] + d * 9, f.an[i][1] + 2]} r1={4.8} r2={3.9} fill={C.shoe} n={[0, -1]} />
          </g>
        );
      })}
      <g>
        <path d={torsoPath} fill={C.line} stroke={C.line} strokeWidth={3.4} strokeLinejoin="round" />
        <path d={torsoPath} fill={glow(trunkOn, C.shirt)} stroke={glow(trunkOn, C.shirt)} strokeWidth={0.5} />
        <Limb a={[CX, f.hipY]} b={[CX, f.hipY - 8]} r1={14} r2={14} fill={C.shorts} outline={false} />
        <Limb a={f.neckBase} b={add(f.neckBase, [0, -L.neck])} r1={5.4} r2={5} fill={C.skin} />
      </g>
      <FrontHead at={f.head} />
      {[0, 1].map((i) => {
        const d = i === 0 ? -1 : 1;
        const sideN: Vec = [d, 0];
        return (
          <g key={`arm${i}`}>
            <Limb a={f.el[i]} b={f.wr[i]} r1={4.8} r2={3.5} fill={glow(armOn, C.skin)} bf={1.2} bb={1.2} n={sideN} hi={C.skinHi} />
            <Limb a={f.sh[i]} b={f.el[i]} r1={6.4} r2={5} fill={glow(armOn, C.skin)} bf={1.6} bb={1.6} n={sideN} hi={C.skinHi} />
            <circle cx={f.sh[i][0]} cy={f.sh[i][1]} r={7.8} fill={glow(delt, C.skin)} stroke={C.line} strokeWidth={1.2} />
            {anim.held && <Held kind={anim.held} at={f.wr[i]} />}
            <circle cx={f.wr[i][0]} cy={f.wr[i][1]} r={4.4} fill={C.skin} stroke={C.line} strokeWidth={1.3} />
          </g>
        );
      })}
    </g>
  );
}

function sampleFront(keys: FrontPose[], ms: number, moveMs: number): FrontPose {
  const n = keys.length;
  const spans = keys.map((k) => (k.hold ?? 200) + moveMs);
  const total = spans.reduce((a, b) => a + b, 0);
  let t = ms % total;
  for (let i = 0; i < n; i++) {
    const hold = keys[i].hold ?? 200;
    if (t < hold) return keys[i];
    t -= hold;
    if (t < moveMs) {
      const u = t / moveMs;
      const k = u * u * (3 - 2 * u);
      const a = keys[i];
      const b = keys[(i + 1) % n];
      const m = (x: number | undefined, y: number | undefined) => (x ?? 0) + ((y ?? 0) - (x ?? 0)) * k;
      return {
        hipY: m(a.hipY, b.hipY),
        ua: m(a.ua, b.ua),
        fa: m(a.fa, b.fa),
        th: m(a.th, b.th),
        sn: m(a.sn, b.sn),
        sh: m(a.sh, b.sh),
        lean: m(a.lean, b.lean),
      };
    }
    t -= moveMs;
  }
  return keys[0];
}

function poseAt(anim: Anim, ms: number) {
  return anim.view === "side"
    ? sample(anim.keys, ms, anim.moveMs ?? 1100)
    : sampleFront(anim.keys, ms, anim.moveMs ?? 1000);
}

export function AnimationFrame({ anim, ms, muscle, className }: { anim: Anim; ms: number; muscle?: Muscle; className?: string }) {
  const pose = poseAt(anim, ms);
  return (
    <svg viewBox="0 -16 360 296" className={className} role="img" aria-hidden>
      <defs>
        <radialGradient id="anim-bg" cx="50%" cy="46%" r="70%">
          <stop offset="0" stopColor="#26221d" />
          <stop offset="1" stopColor="#0f0d0b" />
        </radialGradient>
        <linearGradient id="anim-floor" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#2a2520" />
          <stop offset="1" stopColor="#14110e" />
        </linearGradient>
      </defs>
      <rect x={0} y={-16} width={360} height={296} fill="url(#anim-bg)" />
      <rect x={0} y={FLOOR + 2} width={360} height={30} fill="url(#anim-floor)" />
      <line x1={0} y1={FLOOR + 2.5} x2={360} y2={FLOOR + 2.5} stroke="#4a4239" strokeWidth={1.2} />
      {anim.view === "side" ? (
        <SideScene anim={anim} pose={pose as Pose} muscle={muscle} />
      ) : (
        <FrontScene anim={anim} pose={pose as FrontPose} muscle={muscle} />
      )}
    </svg>
  );
}

/** Animation time at which the peak (second) key is held, for static previews. */
function previewMs(anim: Anim): number {
  const move = anim.moveMs ?? 1100;
  const first = anim.keys[0].hold ?? 200;
  return anim.keys.length > 1 ? first + move + 10 : 0;
}

export function ExerciseAnimation({
  exercise,
  className,
  controls = true,
}: {
  exercise: ExerciseLike;
  className?: string;
  controls?: boolean;
}) {
  const anim = useMemo(() => animationFor(exercise), [exercise.slug, exercise.name]); // eslint-disable-line react-hooks/exhaustive-deps
  const reduced = typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
  const [playing, setPlaying] = useState(!reduced);
  const [ms, setMs] = useState(0);
  const raf = useRef(0);
  const last = useRef(0);

  useEffect(() => {
    if (!anim || !playing) return;
    last.current = performance.now();
    const tick = (now: number) => {
      setMs((m) => m + (now - last.current));
      last.current = now;
      raf.current = requestAnimationFrame(tick);
    };
    raf.current = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf.current);
  }, [anim, playing]);

  if (!anim) return null;
  return (
    <div className={cn("relative aspect-[360/296] w-full max-h-72 rounded-2xl bg-[#0f0d0b] border border-white/[0.08] overflow-hidden", className)}>
      <AnimationFrame anim={anim} ms={playing ? ms : previewMs(anim)} muscle={exercise.primaryMuscle} className="h-full w-full" />
      {controls && (
        <button
          type="button"
          onClick={() => setPlaying((p) => !p)}
          aria-label={playing ? "Pause demonstration" : "Play demonstration"}
          className="absolute top-3 right-3 w-9 h-9 rounded-full bg-black/40 hover:bg-black/60 text-white flex items-center justify-center cursor-pointer"
        >
          {playing ? <Pause className="w-4 h-4 fill-white" /> : <Play className="w-4 h-4 fill-white ml-0.5" />}
        </button>
      )}
    </div>
  );
}

/** Small static still for lists. */
export function ExerciseAnimationThumb({ exercise, className }: { exercise: ExerciseLike; className?: string }) {
  const anim = useMemo(() => animationFor(exercise), [exercise.slug, exercise.name]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!anim) return null;
  return (
    <div className={cn("overflow-hidden rounded-full bg-[#0f0d0b] border border-white/10", className)}>
      <AnimationFrame anim={anim} ms={previewMs(anim)} muscle={exercise.primaryMuscle} className="h-full w-full scale-[1.35]" />
    </div>
  );
}
