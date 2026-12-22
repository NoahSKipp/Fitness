import { useEffect, useMemo, useRef, useState } from "react";
import { Pause, Play } from "lucide-react";
import { FLOOR, L, sample, solve, type Pose, type Solved, type Vec } from "../../lib/anim/rig";
import { animationFor, regionFor, type ExerciseLike } from "../../lib/anim/classify";
import type { Anim, FrontAnim, FrontPose, HeldKind, Prop, Region, SideAnim } from "../../lib/anim/scenes";
import { cn } from "../ui/primitives";

const SKIN = "#e6e0d8";
const FAR = "#7d756c";
const PROP = "#5b554d";
const PROP_FILL = "#2f2b26";
const ACCENT = "var(--color-accent)";

const pt = (v: Vec) => `${v[0].toFixed(1)},${v[1].toFixed(1)}`;

function Seg({ a, b, w, c }: { a: Vec; b: Vec; w: number; c: string }) {
  return <line x1={a[0]} y1={a[1]} x2={b[0]} y2={b[1]} stroke={c} strokeWidth={w} strokeLinecap="round" />;
}

function Held({ kind, at }: { kind: HeldKind; at: Vec }) {
  const [x, y] = at;
  switch (kind) {
    case "barbell":
      return (
        <g>
          <circle cx={x} cy={y} r={13} fill={PROP_FILL} stroke="#a39a91" strokeWidth={2} />
          <circle cx={x} cy={y} r={3} fill="#a39a91" />
        </g>
      );
    case "ez":
      return (
        <g>
          <circle cx={x} cy={y} r={10} fill={PROP_FILL} stroke="#a39a91" strokeWidth={2} />
          <circle cx={x} cy={y} r={2.5} fill="#a39a91" />
        </g>
      );
    case "plate":
      return <circle cx={x} cy={y} r={13} fill="none" stroke="#a39a91" strokeWidth={4} />;
    case "dumbbell":
      return (
        <g>
          <circle cx={x} cy={y} r={8} fill={PROP_FILL} stroke="#a39a91" strokeWidth={2} />
          <circle cx={x} cy={y} r={2} fill="#a39a91" />
        </g>
      );
    case "kettlebell":
      return (
        <g>
          <circle cx={x} cy={y + 12} r={11} fill={PROP_FILL} stroke="#a39a91" strokeWidth={2} />
          <path d={`M${x - 6},${y + 4} Q${x},${y - 6} ${x + 6},${y + 4}`} fill="none" stroke="#a39a91" strokeWidth={3} />
        </g>
      );
    case "bar":
      return <circle cx={x} cy={y} r={4} fill="#a39a91" />;
    default:
      return <circle cx={x} cy={y} r={4.5} fill="#a39a91" />;
  }
}

function Props({ props, s }: { props: Prop[]; s?: Solved }) {
  return (
    <>
      {props.map((p, i) => {
        switch (p.t) {
          case "line":
            return <Seg key={i} a={p.a} b={p.b} w={p.w ?? 4} c={PROP} />;
          case "rect":
            return <rect key={i} x={p.x} y={p.y} width={p.w} height={p.h} rx={p.r ?? 2} fill={PROP_FILL} stroke={PROP} strokeWidth={2} />;
          case "circle":
            return <circle key={i} cx={p.c[0]} cy={p.c[1]} r={p.r} fill={p.fill ? PROP : "none"} stroke={PROP} strokeWidth={3} />;
          case "cable":
            return s ? <Seg key={i} a={p.from} b={s.wrist} w={1.6} c="#8a8178" /> : null;
          case "held":
            return s ? <Held key={i} kind={p.kind} at={s.wrist} /> : null;
          default:
            return null;
        }
      })}
    </>
  );
}

function SideFigure({ s, region }: { s: Solved; region: Region }) {
  const arms = region === "arms" ? ACCENT : SKIN;
  const trunk = region === "trunk" ? ACCENT : SKIN;
  const legs = region === "legs" ? ACCENT : SKIN;
  return (
    <g>
      {/* far side */}
      <Seg a={s.hip} b={s.knee2} w={10} c={region === "legs" ? ACCENT : FAR} />
      <Seg a={s.knee2} b={s.ankle2} w={9} c={region === "legs" ? ACCENT : FAR} />
      <Seg a={s.ankle2} b={s.toe2} w={7} c={FAR} />
      <Seg a={s.shoulder} b={s.elbow2} w={8} c={region === "arms" ? ACCENT : FAR} />
      <Seg a={s.elbow2} b={s.wrist2} w={7} c={region === "arms" ? ACCENT : FAR} />
      {/* trunk */}
      <Seg a={s.hip} b={s.shoulder} w={20} c={trunk} />
      {/* near side */}
      <Seg a={s.hip} b={s.knee} w={11} c={legs} />
      <Seg a={s.knee} b={s.ankle} w={9.5} c={legs} />
      <Seg a={s.ankle} b={s.toe} w={7} c={SKIN} />
      <Seg a={s.neck} b={s.shoulder} w={6} c={SKIN} />
      <circle cx={s.head[0]} cy={s.head[1]} r={L.head} fill={SKIN} />
      <Seg a={s.shoulder} b={s.elbow} w={9} c={arms} />
      <Seg a={s.elbow} b={s.wrist} w={7.5} c={arms} />
    </g>
  );
}

function SideScene({ anim, pose, region }: { anim: SideAnim; pose: Pose; region: Region }) {
  const s = useMemo(() => solve(pose), [pose]);
  return (
    <>
      <Props props={anim.props.filter((p) => p.t !== "held" && p.t !== "cable")} />
      <SideFigure s={s} region={region} />
      <Props props={anim.props.filter((p) => p.t === "held" || p.t === "cable")} s={s} />
    </>
  );
}

// ─── front view ───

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
  const hips: Vec[] = sides.map((d) => [CX + d * 9, p.hipY]);
  const sh: Vec[] = sides.map((d) => [CX + shX + d * 21, shY]);
  const el: Vec[] = sh.map((s, i) => [s[0] + sides[i] * Math.sin(rad(p.ua)) * L.upper, s[1] + Math.cos(rad(p.ua)) * L.upper]);
  const wr: Vec[] = el.map((e, i) => [e[0] + sides[i] * Math.sin(rad(p.fa)) * L.fore, e[1] + Math.cos(rad(p.fa)) * L.fore]);
  const kn: Vec[] = hips.map((h, i) => [h[0] + sides[i] * Math.sin(rad(p.th)) * L.thigh, h[1] + Math.cos(rad(p.th)) * L.thigh]);
  const an: Vec[] = kn.map((k, i) => [k[0] + sides[i] * Math.sin(rad(p.sn)) * L.shin, k[1] + Math.cos(rad(p.sn)) * L.shin]);
  const neckBase: Vec = [CX + shX, shY];
  return { hipY: p.hipY, sh, el, wr, kn, an, head: [CX + shX, shY - L.neck - L.head], neckBase, hips };
}

function FrontScene({ anim, pose, region }: { anim: FrontAnim; pose: FrontPose; region: Region }) {
  const f = useMemo(() => solveFront(pose), [pose]);
  const arms = region === "arms" ? ACCENT : SKIN;
  const trunk = region === "trunk" ? ACCENT : SKIN;
  const legs = region === "legs" ? ACCENT : SKIN;
  const lowest = Math.max(f.an[0][1], f.an[1][1]);
  const dy = FLOOR - 3 - lowest;
  return (
    <g transform={`translate(0 ${dy})`}>
      <Props props={anim.props} />
      {[0, 1].map((i) => (
        <g key={i}>
          <Seg a={f.hips[i]} b={f.kn[i]} w={11} c={legs} />
          <Seg a={f.kn[i]} b={f.an[i]} w={9.5} c={legs} />
          <Seg a={f.an[i]} b={[f.an[i][0] + (i === 0 ? -9 : 9), f.an[i][1] + 1]} w={7} c={SKIN} />
        </g>
      ))}
      <Seg a={[CX, f.hipY]} b={f.neckBase} w={30} c={trunk} />
      <Seg a={f.sh[0]} b={f.sh[1]} w={9} c={trunk} />
      <circle cx={f.head[0]} cy={f.head[1]} r={L.head} fill={SKIN} />
      {[0, 1].map((i) => (
        <g key={i}>
          <Seg a={f.sh[i]} b={f.el[i]} w={9} c={arms} />
          <Seg a={f.el[i]} b={f.wr[i]} w={7.5} c={arms} />
          {anim.held && <Held kind={anim.held} at={f.wr[i]} />}
        </g>
      ))}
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
      const k = (t / moveMs) * (t / moveMs) * (3 - (2 * t) / moveMs);
      const a = keys[i];
      const b = keys[(i + 1) % n];
      const mix = (x: number | undefined, y: number | undefined) => (x ?? 0) + ((y ?? 0) - (x ?? 0)) * k;
      return {
        hipY: mix(a.hipY, b.hipY),
        ua: mix(a.ua, b.ua),
        fa: mix(a.fa, b.fa),
        th: mix(a.th, b.th),
        sn: mix(a.sn, b.sn),
        sh: mix(a.sh, b.sh),
        lean: mix(a.lean, b.lean),
      };
    }
    t -= moveMs;
  }
  return keys[0];
}

/** Pose of an animation at a point in time. */
function poseAt(anim: Anim, ms: number) {
  return anim.view === "side"
    ? sample(anim.keys, ms, anim.moveMs ?? 1100)
    : sampleFront(anim.keys, ms, anim.moveMs ?? 1000);
}

export function AnimationFrame({ anim, ms, region, className }: { anim: Anim; ms: number; region: Region; className?: string }) {
  const pose = poseAt(anim, ms);
  return (
    <svg viewBox="0 -16 360 296" className={className} role="img" aria-hidden>
      <line x1={20} y1={FLOOR + 2} x2={340} y2={FLOOR + 2} stroke="#3a352f" strokeWidth={3} strokeLinecap="round" />
      {anim.view === "side" ? (
        <SideScene anim={anim} pose={pose as Pose} region={region} />
      ) : (
        <FrontScene anim={anim} pose={pose as FrontPose} region={region} />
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
  const region = regionFor(exercise.primaryMuscle);
  return (
    <div className={cn("relative aspect-[360/296] w-full max-h-72 rounded-2xl bg-[#14120f] border border-white/[0.08] overflow-hidden", className)}>
      <AnimationFrame anim={anim} ms={playing ? ms : previewMs(anim)} region={region} className="h-full w-full" />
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
    <div className={cn("overflow-hidden rounded-full bg-[#14120f] border border-white/10", className)}>
      <AnimationFrame anim={anim} ms={previewMs(anim)} region={regionFor(exercise.primaryMuscle)} className="h-full w-full scale-[1.35]" />
    </div>
  );
}
