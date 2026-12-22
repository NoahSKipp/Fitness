import { FLOOR, L, solve, type Pose, type Vec } from "./rig";
import {
  fromShoulder,
  plankPose,
  supineLine,
  type Anim,
  type FrontAnim,
  type HeldKind,
  type Prop,
  type SideAnim,
} from "./scenes";

const side = (keys: Pose[], props: Prop[], moveMs = 1100): SideAnim => ({ view: "side", keys, props, moveMs });
const held = (kind: HeldKind): Prop => ({ t: "held", kind });
const post = (x: number, y1 = 20, y2 = FLOOR): Prop => ({ t: "line", a: [x, y1], b: [x, y2], w: 4 });
const AN: Vec = [170, 245];
const H0: Vec = [170, 141];

// ───────────────────────── presses ─────────────────────────

const benchProps = (): Prop[] => [
  { t: "rect", x: 104, y: 212, w: 134, h: 9, r: 3 },
  { t: "line", a: [128, 221], b: [128, FLOOR], w: 4 },
  { t: "line", a: [214, 221], b: [214, FLOOR], w: 4 },
];

export function benchPress(o: { incline?: boolean; kind: HeldKind; rails?: boolean }): SideAnim {
  const tr = o.incline ? -50 : -90;
  const hip: Vec = [o.incline ? 202 : 192, 203];
  const base: Pose = { hip, tr, ankle: [262, 245], kb: -1, eb: 1 };
  const bottom: Pose = { ...base, handRel: o.incline ? [28, -34] : [30, -32], hold: 160 };
  const top: Pose = { ...base, handRel: o.incline ? [18, -72] : [8, -74], hold: 160 };
  const props: Prop[] = o.incline
    ? [
        { t: "line", a: [186, 211], b: [138, 168], w: 10 },
        { t: "rect", x: 176, y: 212, w: 66, h: 8, r: 3 },
        { t: "line", a: [214, 220], b: [214, FLOOR], w: 4 },
      ]
    : benchProps();
  if (o.rails) props.push({ t: "line", a: [hip[0] - 40, 80], b: [hip[0] - 40, 205], w: 3 });
  props.push(held(o.kind));
  return side([bottom, top], props);
}

export function flyLying(): SideAnim {
  const base: Pose = { hip: [192, 203], tr: -90, ankle: [262, 245], kb: -1, eb: 1 };
  return side(
    [
      { ...base, handRel: [14, -30], hold: 200 },
      { ...base, handRel: [6, -76], hold: 200 },
    ],
    [...benchProps(), held("dumbbell")]
  );
}

export function seatedPressForward(o: { fly?: boolean; kind?: HeldKind }): SideAnim {
  const base: Pose = { hip: [176, 205], tr: -6, ankle: [232, 245], kb: -1, eb: 1 };
  const [a, b]: [Vec, Vec] = o.fly ? [[6, 2], [66, 2]] : [[20, 2], [78, -2]];
  return side(
    [
      { ...base, handRel: a, hold: 200 },
      { ...base, handRel: b, hold: 200 },
    ],
    [
      { t: "rect", x: 150, y: 212, w: 56, h: 8, r: 3 },
      { t: "line", a: [158, 212], b: [150, 120], w: 12 },
      { t: "line", a: [190, 220], b: [190, FLOOR], w: 4 },
      held(o.kind ?? "handle"),
    ]
  );
}

export function overheadPress(o: { seated?: boolean; kind: HeldKind; arnold?: boolean }): SideAnim {
  const base: Pose = o.seated
    ? { hip: [170, 205], tr: 0, ankle: [222, 245], kb: -1, eb: 1 }
    : { hip: H0, tr: 0, ankle: AN, kb: -1, eb: 1 };
  const props: Prop[] = o.seated
    ? [
        { t: "rect", x: 142, y: 212, w: 56, h: 8, r: 3 },
        { t: "line", a: [150, 212], b: [146, 100], w: 10 },
        { t: "line", a: [172, 220], b: [172, FLOOR], w: 4 },
      ]
    : [];
  props.push(held(o.kind));
  return side(
    [
      { ...base, handRel: o.arnold ? [22, 8] : [16, -4], hold: 160 },
      { ...base, handRel: [4, -76], hold: 160 },
    ],
    props
  );
}

export function cableFly(o: { low?: boolean }): SideAnim {
  const base: Pose = { hip: H0, tr: 12, ankle: [196, 245], ankle2: [140, 245], kb: -1, eb: 1 };
  return side(
    o.low
      ? [
          { ...base, handRel: [22, 50], hold: 160 },
          { ...base, handRel: [64, -22], hold: 160 },
        ]
      : [
          { ...base, handRel: [-4, -34], hold: 160 },
          { ...base, handRel: [62, 40], hold: 160 },
        ],
    [{ t: "cable", from: o.low ? [96, 236] : [96, 30] }, held("handle")]
  );
}

// ───────────────────────── bodyweight push / pull ─────────────────────────

export function pushUp(): SideAnim {
  const toe: Vec = [60, 246];
  const top = plankPose(168, toe, undefined);
  // Hands under the shoulders at the top of the rep.
  const hx = top.hip[0] + Math.sin((top.tr * Math.PI) / 180) * L.trunk;
  const hand: Vec = [hx, 244];
  const a = plankPose(168, toe, hand, { eb: 1, hold: 220 });
  const b = plankPose(222, toe, hand, { eb: 1, hold: 220 });
  return side([a, b], [{ t: "circle", c: hand, r: 3, fill: true }], 1000);
}

export function plank(): SideAnim {
  const toe: Vec = [60, 246];
  const a = plankPose(206, toe, undefined, { ua: 0, fa: 90, hold: 600 });
  const b = plankPose(204, toe, undefined, { ua: 0, fa: 90, hold: 600 });
  return side([a, b], [], 1600);
}

export function dip(o: { lean: number }): SideAnim {
  const bar: Vec = [190, 150];
  const legs = { th: 14, sn: -56, hand: bar, eb: 1 };
  return side(
    [
      fromShoulder([190, 72], o.lean, { ...legs, hold: 200 }),
      fromShoulder([190, 114], o.lean, { ...legs, hold: 200 }),
    ],
    [{ t: "line", a: [190, 150], b: [190, FLOOR], w: 4 }, { t: "line", a: [170, 150], b: [226, 150], w: 5 }]
  );
}

export function pullUp(o: { assisted?: boolean }): SideAnim {
  const bar: Vec = [190, 22];
  const legs = { th: 4, sn: -52, hand: bar, eb: -1 };
  const props: Prop[] = [
    { t: "line", a: [190, 22], b: [236, 22], w: 5 },
    { t: "line", a: [236, 22], b: [236, FLOOR], w: 4 },
    { t: "circle", c: bar, r: 4, fill: true },
  ];
  if (o.assisted) props.push({ t: "rect", x: 150, y: 216, w: 50, h: 10, r: 4 });
  return side(
    [
      fromShoulder([190, 96], 4, { ...legs, hold: 240 }),
      fromShoulder([196, 58], 12, { ...legs, hold: 240 }),
    ],
    props,
    1300
  );
}

export function deadHang(): SideAnim {
  const bar: Vec = [190, 22];
  const legs = { th: 4, sn: -52, hand: bar, eb: -1 };
  return side(
    [fromShoulder([190, 96], 4, legs), fromShoulder([190, 97], 4, legs)],
    [
      { t: "line", a: [190, 22], b: [236, 22], w: 5 },
      { t: "line", a: [236, 22], b: [236, FLOOR], w: 4 },
      { t: "circle", c: bar, r: 4, fill: true },
    ],
    1800
  );
}

export function invertedRow(): SideAnim {
  const heel: Vec = [268, 238];
  const mid = supineLine(190, heel);
  // Bar sits above the chest at mid-rep.
  const sx = mid.hip[0] - Math.sin((-mid.tr * Math.PI) / 180) * L.trunk;
  const bar: Vec = [sx, 132];
  const a = supineLine(210, heel, { hand: bar, eb: 1, hold: 200 });
  const b = supineLine(160, heel, { hand: bar, eb: 1, hold: 200 });
  return side(
    [a, b],
    [
      { t: "line", a: [bar[0], 132], b: [bar[0] + 46, 132], w: 5 },
      { t: "line", a: [bar[0] + 46, 132], b: [bar[0] + 46, FLOOR], w: 4 },
      { t: "circle", c: bar, r: 4, fill: true },
    ],
    1200
  );
}

// ───────────────────────── pulls ─────────────────────────

export function pulldown(o: { straightArm?: boolean }): SideAnim {
  if (o.straightArm) {
    const base: Pose = { hip: [158, 141], tr: 22, ankle: AN, kb: -1 };
    return side(
      [
        { ...base, ua: 150, fa: 150, hold: 200 },
        { ...base, ua: 18, fa: 18, hold: 200 },
      ],
      [{ t: "cable", from: [196, 10] }, held("handle")]
    );
  }
  const base: Pose = { hip: [150, 205], tr: -8, ankle: [206, 245], kb: -1, eb: 1 };
  return side(
    [
      { ...base, handRel: [26, -76], hold: 200 },
      { ...base, handRel: [24, -2], hold: 200 },
    ],
    [
      { t: "cable", from: [190, 8] },
      { t: "rect", x: 124, y: 212, w: 56, h: 8, r: 3 },
      { t: "line", a: [124, 212], b: [118, 110], w: 8 },
      { t: "line", a: [172, 192], b: [210, 192], w: 8 },
      { t: "line", a: [150, 220], b: [150, FLOOR], w: 4 },
      held("handle"),
    ]
  );
}

export function barbellRow(o: { kind: HeldKind; pendlay?: boolean; tbar?: boolean }): SideAnim {
  const tr = o.pendlay ? 80 : o.tbar ? 52 : 58;
  const base: Pose = o.pendlay
    ? { hip: [128, 168], tr, ankle: AN, kb: -1, eb: 1 }
    : { hip: [138, 160], tr, ankle: AN, kb: -1, eb: 1 };
  const low: [number, number] = o.pendlay ? [0, 78] : [0, 78];
  return side(
    [
      { ...base, handRel: low, hold: 160 },
      { ...base, handRel: o.pendlay ? [-26, 34] : [-34, 40], hold: 160 },
    ],
    [held(o.kind)]
  );
}

export function dumbbellRow(o: { supported?: boolean }): SideAnim {
  if (o.supported) {
    const base: Pose = { hip: [150, 172], tr: 36, ankle: [172, 245], kb: -1, eb: 1 };
    return side(
      [
        { ...base, handRel: [6, 76], hold: 160 },
        { ...base, handRel: [-26, 28], hold: 160 },
      ],
      [{ t: "line", a: [118, 214], b: [212, 120], w: 10 }, { t: "line", a: [150, 230], b: [150, FLOOR], w: 4 }, held("dumbbell")]
    );
  }
  const base: Pose = { hip: [150, 152], tr: 72, ankle: AN, ankle2: [150, 245], kb: -1, eb: 1, hand2: [196, 206] };
  return side(
    [
      { ...base, handRel: [2, 78], hold: 160 },
      { ...base, handRel: [-30, 38], hold: 160 },
    ],
    [
      { t: "rect", x: 160, y: 212, w: 80, h: 9, r: 3 },
      { t: "line", a: [178, 221], b: [178, FLOOR], w: 4 },
      { t: "line", a: [226, 221], b: [226, FLOOR], w: 4 },
      held("dumbbell"),
    ]
  );
}

export function seatedRow(o: { machine?: boolean }): SideAnim {
  const base: Pose = { hip: [138, 205], tr: 10, ankle: [212, 242], kb: -1, eb: 1 };
  const props: Prop[] = [
    { t: "rect", x: 112, y: 212, w: 50, h: 8, r: 3 },
    { t: "line", a: [236, 220], b: [236, 252], w: 4 },
    { t: "line", a: [232, 236], b: [250, 236], w: 6 },
  ];
  if (o.machine) {
    return side(
      [
        { ...base, tr: 4, handRel: [64, -34], hold: 160 },
        { ...base, tr: -6, handRel: [10, 4], hold: 160 },
      ],
      [...props, { t: "line", a: [170, 130], b: [182, 175], w: 12 }, held("handle")]
    );
  }
  return side(
    [
      { ...base, handRel: [76, 0], hold: 160 },
      { ...base, tr: -6, handRel: [22, 10], hold: 160 },
    ],
    [...props, { t: "cable", from: [330, 150] }, held("handle")]
  );
}

export function singleArmCableRow(): SideAnim {
  const base: Pose = { hip: [150, 150], tr: 20, ankle: [182, 245], ankle2: [128, 245], kb: -1, eb: 1 };
  return side(
    [
      { ...base, handRel: [72, 4], hold: 160 },
      { ...base, handRel: [8, 24], hold: 160 },
    ],
    [{ t: "cable", from: [330, 175] }, held("handle")]
  );
}

export function facePull(): SideAnim {
  const base: Pose = { hip: H0, tr: 0, ankle: AN, kb: -1, eb: -1 };
  return side(
    [
      { ...base, handRel: [74, -8], hold: 160 },
      { ...base, handRel: [10, -16], hold: 160 },
    ],
    [{ t: "cable", from: [330, 82] }, held("handle")]
  );
}

export function pullover(): SideAnim {
  const base: Pose = { hip: [192, 203], tr: -90, ankle: [262, 245], kb: -1 };
  return side(
    [
      { ...base, ua: 175, fa: 175, hold: 200 },
      { ...base, ua: 262, fa: 262, hold: 200 },
    ],
    [...benchProps(), held("dumbbell")],
    1400
  );
}

// ───────────────────────── arms ─────────────────────────

export function curl(o: { kind: HeldKind; cable?: boolean; hammer?: boolean }): SideAnim {
  const base: Pose = { hip: H0, tr: 0, ankle: AN, ua: 4 };
  const props: Prop[] = [];
  if (o.cable) props.push({ t: "cable", from: [250, 238] });
  props.push(held(o.kind));
  return side(
    [
      { ...base, fa: 4, hold: 180 },
      { ...base, fa: 152, hold: 180 },
    ],
    props
  );
}

export function inclineCurl(): SideAnim {
  const base: Pose = { hip: [158, 205], tr: -42, ankle: [206, 245], kb: -1, ua: -4 };
  return side(
    [
      { ...base, fa: -4, hold: 180 },
      { ...base, fa: 140, hold: 180 },
    ],
    [
      { t: "line", a: [166, 211], b: [108, 150], w: 10 },
      { t: "rect", x: 150, y: 212, w: 50, h: 8, r: 3 },
      { t: "line", a: [176, 220], b: [176, FLOOR], w: 4 },
      held("dumbbell"),
    ]
  );
}

export function preacherCurl(o: { kind: HeldKind }): SideAnim {
  const base: Pose = { hip: [130, 205], tr: 10, ankle: [176, 245], kb: -1, ua: 42 };
  return side(
    [
      { ...base, fa: 42, hold: 180 },
      { ...base, fa: 160, hold: 180 },
    ],
    [
      { t: "rect", x: 106, y: 212, w: 50, h: 8, r: 3 },
      { t: "line", a: [150, 156], b: [182, 196], w: 10 },
      { t: "line", a: [168, 196], b: [168, FLOOR], w: 4 },
      held(o.kind),
    ]
  );
}

export function concentrationCurl(): SideAnim {
  const base: Pose = { hip: [150, 205], tr: 46, ankle: [200, 245], kb: -1, ua: 0 };
  return side(
    [
      { ...base, fa: 6, hold: 180 },
      { ...base, fa: 150, hold: 180 },
    ],
    [{ t: "rect", x: 126, y: 212, w: 56, h: 8, r: 3 }, { t: "line", a: [150, 220], b: [150, FLOOR], w: 4 }, held("dumbbell")]
  );
}

export function bayesianCurl(): SideAnim {
  const base: Pose = { hip: H0, tr: 6, ankle: [186, 245], ankle2: [150, 245], kb: -1, ua: -38 };
  return side(
    [
      { ...base, fa: -38, hold: 180 },
      { ...base, fa: 100, hold: 180 },
    ],
    [{ t: "cable", from: [96, 238] }, held("handle")]
  );
}

export function wristCurl(): SideAnim {
  const base: Pose = { hip: [150, 205], tr: 34, ankle: [200, 245], kb: -1, ua: 28 };
  return side(
    [
      { ...base, fa: 78, hold: 200 },
      { ...base, fa: 118, hold: 200 },
    ],
    [{ t: "rect", x: 126, y: 212, w: 56, h: 8, r: 3 }, { t: "line", a: [150, 220], b: [150, FLOOR], w: 4 }, held("dumbbell")],
    800
  );
}

export function pushdown(o: { seated?: boolean }): SideAnim {
  const base: Pose = o.seated
    ? { hip: [160, 205], tr: 4, ankle: [212, 245], kb: -1, ua: 4 }
    : { hip: H0, tr: 6, ankle: AN, ua: 4 };
  const props: Prop[] = [{ t: "cable", from: [176, 8] }];
  if (o.seated) props.push({ t: "rect", x: 132, y: 212, w: 56, h: 8, r: 3 }, { t: "line", a: [160, 220], b: [160, FLOOR], w: 4 });
  props.push(held("handle"));
  return side(
    [
      { ...base, fa: 140, hold: 180 },
      { ...base, fa: 8, hold: 180 },
    ],
    props
  );
}

export function overheadExtension(o: { kind: HeldKind; cable?: boolean }): SideAnim {
  const base: Pose = { hip: H0, tr: 0, ankle: AN, ua: 168 };
  const props: Prop[] = [];
  if (o.cable) props.push({ t: "cable", from: [104, 236] });
  props.push(held(o.kind));
  return side(
    [
      { ...base, fa: 170, hold: 200 },
      { ...base, fa: 340, hold: 200 },
    ],
    props,
    1200
  );
}

export function skullCrusher(): SideAnim {
  const base: Pose = { hip: [192, 203], tr: -90, ankle: [262, 245], kb: -1, ua: 174 };
  return side(
    [
      { ...base, fa: 176, hold: 200 },
      { ...base, fa: 262, hold: 200 },
    ],
    [...benchProps(), held("ez")],
    1200
  );
}

export function kickback(): SideAnim {
  const base: Pose = { hip: [140, 150], tr: 78, ankle: AN, kb: -1, ua: -84 };
  return side(
    [
      { ...base, fa: -6, hold: 180 },
      { ...base, fa: -86, hold: 180 },
    ],
    [held("dumbbell")]
  );
}

export function gluteKickback(): SideAnim {
  const base: Pose = { hip: [150, 152], tr: 40, ankle: [150, 245], kb: -1, hand: [206, 168], eb: 1 };
  return side(
    [
      { ...base, ankle2: [176, 240], hold: 160 },
      { ...base, ankle2: [84, 196], hold: 160 },
    ],
    [{ t: "line", a: [214, 90], b: [214, FLOOR], w: 5 }, { t: "line", a: [206, 168], b: [222, 168], w: 5 }]
  );
}

// ───────────────────────── shoulders ─────────────────────────

export function frontRaise(): SideAnim {
  const base: Pose = { hip: H0, tr: 0, ankle: AN };
  return side(
    [
      { ...base, ua: 4, fa: 4, hold: 180 },
      { ...base, ua: 92, fa: 92, hold: 180 },
    ],
    [held("plate")]
  );
}

export function uprightRow(): SideAnim {
  const base: Pose = { hip: H0, tr: 0, ankle: AN, eb: -1 };
  return side(
    [
      { ...base, handRel: [8, 74], hold: 160 },
      { ...base, handRel: [16, 20], hold: 160 },
    ],
    [{ t: "cable", from: [240, 238] }, held("handle")]
  );
}

// ───────────────────────── legs ─────────────────────────

export function squat(o: {
  kind?: HeldKind;
  front?: boolean;
  goblet?: boolean;
  rails?: boolean;
  hack?: boolean;
}): SideAnim {
  const top: Pose = { hip: [166, 141], tr: 6, ankle: AN, kb: -1, eb: -1, hold: 180 };
  const bot: Pose = { hip: [126, 192], tr: o.front || o.goblet ? 28 : 40, ankle: AN, kb: -1, eb: -1, hold: 180 };
  const rel: Vec = o.goblet ? [20, 14] : o.front ? [16, -6] : [-3, -5];
  const props: Prop[] = [];
  if (o.rails) props.push({ t: "line", a: [168, 70], b: [168, 236], w: 3 });
  if (o.hack) props.push({ t: "line", a: [110, 230], b: [190, 100], w: 10 });
  if (!o.hack) props.push(held(o.kind ?? "barbell"));
  return side([{ ...top, handRel: o.hack ? [14, 10] : rel }, { ...bot, handRel: o.hack ? [14, 10] : rel }], props, 1300);
}

export function legPress(): SideAnim {
  const base: Pose = { hip: [104, 206], tr: -52, kb: -1, handRel: [26, 22], eb: 1 };
  return side(
    [
      { ...base, ankle: [176, 168], hold: 200 },
      { ...base, ankle: [206, 196], hold: 200 },
    ],
    [
      { t: "line", a: [112, 214], b: [70, 160], w: 12 },
      { t: "line", a: [96, 216], b: [150, 216], w: 8 },
      { t: "line", a: [188, 150], b: [224, 214], w: 8 },
    ],
    1300
  );
}

export function legExtension(): SideAnim {
  const base: Pose = { hip: [150, 205], tr: -6, th: 90, kb: -1 };
  return side(
    [
      { ...base, sn: 4, hold: 200 },
      { ...base, sn: 86, hold: 200 },
    ],
    [
      { t: "rect", x: 126, y: 212, w: 58, h: 8, r: 3 },
      { t: "line", a: [134, 212], b: [126, 140], w: 10 },
      { t: "line", a: [160, 220], b: [160, FLOOR], w: 4 },
    ]
  );
}

export function legCurlLying(): SideAnim {
  const base: Pose = { hip: [150, 202], tr: -90, th: 90 };
  return side(
    [
      { ...base, sn: 92, hold: 200 },
      { ...base, sn: 178, hold: 200 },
    ],
    [
      { t: "rect", x: 98, y: 210, w: 150, h: 9, r: 3 },
      { t: "line", a: [118, 219], b: [118, FLOOR], w: 4 },
      { t: "line", a: [230, 219], b: [230, FLOOR], w: 4 },
    ]
  );
}

export function legCurlSeated(): SideAnim {
  const base: Pose = { hip: [150, 205], tr: -6, th: 90 };
  return side(
    [
      { ...base, sn: 86, hold: 200 },
      { ...base, sn: 8, hold: 200 },
    ],
    [
      { t: "rect", x: 126, y: 212, w: 58, h: 8, r: 3 },
      { t: "line", a: [134, 212], b: [126, 140], w: 10 },
      { t: "line", a: [160, 220], b: [160, FLOOR], w: 4 },
    ]
  );
}

export function lunge(o: { bulgarian?: boolean; kind?: HeldKind }): SideAnim {
  const hands: Partial<Pose> = { handRel: [2, 74] };
  const rear: Vec = o.bulgarian ? [104, 198] : [102, 242];
  const top: Pose = { hip: [166, 141], tr: 4, ankle: [214, 245], ankle2: rear, kb: -1, ...hands, hold: 160, ft: 0 };
  const bot: Pose = { hip: [168, o.bulgarian ? 186 : 196], tr: 4, ankle: [214, 245], ankle2: rear, kb: -1, ...hands, hold: 160, ft: 0 };
  const props: Prop[] = [];
  if (o.bulgarian) props.push({ t: "rect", x: 78, y: 204, w: 50, h: 9, r: 3 }, { t: "line", a: [92, 213], b: [92, FLOOR], w: 4 });
  props.push(held(o.kind ?? "dumbbell"));
  return side([top, bot], props, 1200);
}

export function stepUp(): SideAnim {
  const hands: Partial<Pose> = { handRel: [2, 74] };
  const lower: Pose = { hip: [166, 140], tr: 4, ankle: [206, 202], ankle2: [150, 245], kb: -1, ...hands, hold: 180 };
  const upper: Pose = { hip: [200, 98], tr: 4, ankle: [206, 202], ankle2: [200, 168], kb: -1, ...hands, hold: 180 };
  return side(
    [lower, upper],
    [{ t: "rect", x: 176, y: 204, w: 70, h: 46, r: 3 }, held("dumbbell")],
    1200
  );
}

export function hinge(o: { kind?: HeldKind; goodMorning?: boolean; romanian?: boolean }): SideAnim {
  const top: Pose = { hip: [168, 141], tr: 2, ankle: AN, kb: -1, hold: 160 };
  const bot: Pose = { hip: [114, 152], tr: 72, ankle: AN, kb: -1, hold: 160 };
  const hands: Vec = o.goodMorning ? [-3, -5] : [4, 78];
  return side(
    [
      { ...top, handRel: hands },
      { ...bot, handRel: hands },
    ],
    [held(o.kind ?? "barbell")],
    1400
  );
}

export function deadlift(o: { kind?: HeldKind; sumo?: boolean }): SideAnim {
  const top: Pose = { hip: [168, 141], tr: 2, ankle: AN, kb: -1, hold: 200 };
  const bot: Pose = { hip: [124, o.sumo ? 188 : 184], tr: o.sumo ? 48 : 62, ankle: AN, kb: -1, hold: 200 };
  return side(
    [
      { ...top, handRel: [4, 78] },
      { ...bot, hand: [170, 236] },
    ],
    [held(o.kind ?? "barbell")],
    1300
  );
}

export function hipThrust(o: { bar?: boolean; rails?: boolean }): SideAnim {
  const sh: Vec = [126, 214];
  const a = fromShoulder(sh, -92, { ankle: [236, 245], kb: -1, hold: 200 });
  const b = fromShoulder(sh, -128, { ankle: [236, 245], kb: -1, hold: 200 });
  const withBar = (p: Pose): Pose =>
    o.bar ? { ...p, handRel: [60, 18] } : { ...p, handRel: [32, 28] };
  const props: Prop[] = [{ t: "rect", x: 96, y: 222, w: 56, h: 28, r: 4 }];
  if (o.rails) props.push({ t: "line", a: [190, 60], b: [190, 236], w: 3 });
  if (o.bar) props.push(held("barbell"));
  return side([withBar(a), withBar(b)], props, 1200);
}

export function gluteBridge(): SideAnim {
  const sh: Vec = [118, 238];
  const a = fromShoulder(sh, -92, { ankle: [232, 245], kb: -1, ua: 70, fa: 70, hold: 200 });
  const b = fromShoulder(sh, -125, { ankle: [232, 245], kb: -1, ua: 70, fa: 70, hold: 200 });
  return side([a, b], [], 1200);
}

export function backExtension(): SideAnim {
  const base: Pose = { hip: [180, 158], tr: 0, th: -40, sn: -40, ft: 40 };
  return side(
    [
      { ...base, tr: 104, handRel: [20, 14], hold: 200 },
      { ...base, tr: 38, handRel: [20, 14], hold: 200 },
    ],
    [
      { t: "line", a: [196, 190], b: [208, 150], w: 12 },
      { t: "line", a: [200, 190], b: [226, FLOOR], w: 5 },
      { t: "line", a: [124, 224], b: [158, 192], w: 8 },
      { t: "line", a: [140, 210], b: [118, FLOOR], w: 4 },
    ],
    1300
  );
}

export function kettlebellSwing(): SideAnim {
  const bot: Pose = { hip: [120, 156], tr: 62, ankle: AN, kb: -1, handRel: [-16, 30], hold: 120 };
  const top: Pose = { hip: [166, 141], tr: 2, ankle: AN, kb: -1, handRel: [78, -2], hold: 120 };
  return side([bot, top], [held("kettlebell")], 900);
}

export function calfRaise(o: { seated?: boolean }): SideAnim {
  if (o.seated) {
    const base: Pose = { hip: [140, 190], tr: 4, th: 86, sn: 4, kb: -1 };
    return side(
      [
        { ...base, ft: 0, hold: 180 },
        { ...base, ft: 38, hold: 180 },
      ],
      [{ t: "rect", x: 150, y: 168, w: 56, h: 14, r: 4 }, { t: "rect", x: 112, y: 197, w: 50, h: 8, r: 3 }],
      800
    );
  }
  const mk = (lift: number, ft: number): Pose => ({
    hip: [170, 141 - lift],
    tr: 0,
    ankle: [170, 245 - lift],
    ft,
    hold: 220,
    ground: false,
  });
  return side([mk(0, 0), mk(16, 62)], [{ t: "rect", x: 132, y: 78, w: 70, h: 12, r: 5 }], 800);
}

export function nordicCurl(): SideAnim {
  const knee: Vec = [170, 245];
  const mk = (a: number): Pose => {
    const u: Vec = [Math.sin((a * Math.PI) / 180) * L.thigh, -Math.cos((a * Math.PI) / 180) * L.thigh];
    return {
      hip: [knee[0] + u[0], knee[1] + u[1]],
      tr: a,
      th: -a,
      sn: -90,
      ft: 0,
      handRel: a > 50 ? [30, 52] : [20, 40],
      eb: 1,
      hold: 200,
    };
  };
  return side([mk(2), mk(78)], [{ t: "line", a: [104, 238], b: [126, 238], w: 6 }, { t: "line", a: [112, 232], b: [112, 246], w: 3 }], 1500);
}

export function wallSit(): SideAnim {
  const base: Pose = { hip: [132, 186], tr: 0, th: 90, sn: 0, handRel: [16, 40], hold: 900 };
  return side([base, { ...base, hip: [132, 187] }], [{ t: "line", a: [118, 90], b: [118, FLOOR], w: 6 }], 1800);
}

// ───────────────────────── core ─────────────────────────

export function cableCrunch(): SideAnim {
  const base: Pose = { hip: [188, 192], tr: 0, th: 0, sn: -90, ft: -30 };
  return side(
    [
      { ...base, tr: 4, handRel: [16, -22], hold: 160 },
      { ...base, tr: 88, handRel: [34, 14], hold: 160 },
    ],
    [{ t: "cable", from: [200, 8] }, held("handle")],
    1100
  );
}

export function hangingLegRaise(): SideAnim {
  const mk = (a: number): Pose => ({ hip: [190, 144], tr: 0, th: a, sn: a, ft: 0, hand: [190, 6], eb: -1, hold: 160 });
  const keyA = mk(4);
  const keyB = { ...mk(86), sn: 80 };
  return side(
    [keyA, keyB],
    [{ t: "line", a: [190, 6], b: [236, 6], w: 5 }, { t: "line", a: [236, 6], b: [236, FLOOR], w: 4 }],
    1200
  );
}

export function abWheel(): SideAnim {
  const wheelA: Vec = [196, 238];
  const wheelB: Vec = [284, 238];
  const knee: Vec = [150, 245];
  const mk = (tr: number, hand: Vec): Pose => ({
    hip: [knee[0] + 4, knee[1] - L.thigh + 2],
    tr,
    th: 0,
    sn: -90,
    ft: 0,
    hand,
    eb: 1,
    hold: 200,
  });
  return side(
    [mk(14, wheelA), mk(80, wheelB)],
    [held("plate")],
    1400
  );
}

export function russianTwist(): SideAnim {
  const base: Pose = { hip: [180, 222], tr: -28, th: 124, sn: 74, kb: -1, eb: 1 };
  return side(
    [
      { ...base, handRel: [40, 14], hold: 140 },
      { ...base, handRel: [34, -22], hold: 140 },
    ],
    [held("plate")],
    800
  );
}

export function woodChop(): SideAnim {
  const base: Pose = { hip: H0, tr: 6, ankle: [190, 245], ankle2: [150, 245], kb: -1, eb: 1 };
  return side(
    [
      { ...base, handRel: [26, -72], hold: 160 },
      { ...base, tr: 24, handRel: [40, 46], hold: 160 },
    ],
    [{ t: "cable", from: [90, 8] }, held("handle")]
  );
}

export function pallof(): SideAnim {
  const base: Pose = { hip: H0, tr: 0, ankle: [184, 245], ankle2: [156, 245], kb: -1, eb: 1 };
  return side(
    [
      { ...base, handRel: [16, 10], hold: 220 },
      { ...base, handRel: [76, 4], hold: 220 },
    ],
    [{ t: "cable", from: [330, 94] }, held("handle")],
    1100
  );
}

export function deadBug(): SideAnim {
  const base: Pose = { hip: [192, 238], tr: -90, kb: -1, eb: 1 };
  const A: Pose = { ...base, th: 180, sn: 90, ua: 180, fa: 180, th2: 96, sn2: 96, ua2: -88, fa2: -88, hold: 200 };
  const B: Pose = { ...base, th: 96, sn: 96, ua: -88, fa: -88, th2: 180, sn2: 90, ua2: 180, fa2: 180, hold: 200 };
  return side([A, B], [], 1300);
}

// ───────────────────────── full-body / cardio ─────────────────────────

export function burpee(): SideAnim {
  const toe: Vec = [60, 246];
  const raw = plankPose(172, toe, [196, 244], { eb: 1, hold: 160 });
  // Express the plank with IK targets too so it blends cleanly with the squat thrust.
  const plank: Pose = { ...raw, ankle: solve(raw).ankle, kb: -1, th: undefined, sn: undefined };
  const stand: Pose = { hip: [168, 141], tr: 0, ankle: AN, kb: -1, handRel: [2, 76], hold: 160 };
  const crouch: Pose = { hip: [138, 196], tr: 44, ankle: AN, kb: -1, hand: [196, 244], eb: 1, hold: 160 };
  const jump: Pose = { hip: [168, 100], tr: 0, ankle: [168, 202], kb: -1, handRel: [4, -70], eb: 1, hold: 120 };
  return side([stand, crouch, plank, crouch, jump], [], 500);
}

export function cleanAndPress(): SideAnim {
  const floor: Pose = { hip: [124, 184], tr: 62, ankle: AN, kb: -1, hand: [170, 236], hold: 160 };
  const rack: Pose = { hip: H0, tr: 2, ankle: AN, kb: -1, handRel: [16, -4], eb: 1, hold: 160 };
  const over: Pose = { hip: H0, tr: 0, ankle: AN, kb: -1, handRel: [4, -76], eb: 1, hold: 160 };
  return side([floor, rack, over, rack], [held("barbell")], 800);
}

export function walkCycle(o: { run?: boolean; weights?: boolean; stairs?: boolean }): SideAnim {
  const s = o.run ? 1.5 : 1;
  const mk = (ph: number): Pose => {
    const a = Math.sin(ph);
    const b = Math.sin(ph + Math.PI);
    const thN = a * 34 * s;
    const thF = b * 34 * s;
    const knN = Math.max(0, Math.cos(ph)) * 55 * s;
    const knF = Math.max(0, -Math.cos(ph)) * 55 * s;
    return {
      hip: [170, 141],
      tr: o.run ? 12 : 3,
      th: thN,
      sn: thN - knN,
      th2: thF,
      sn2: thF - knF,
      ft: 0,
      ua: -a * 34 * s,
      fa: -a * 34 * s + (o.run ? 80 : 14),
      ua2: -b * 34 * s,
      fa2: -b * 34 * s + (o.run ? 80 : 14),
      ground: true,
      hold: 0,
    };
  };
  const keys = [0, 1, 2, 3, 4, 5, 6, 7].map((i) => mk((i * Math.PI) / 4));
  return side(keys, o.weights ? [held("dumbbell")] : [], o.run ? 110 : 150);
}

export function cycling(): SideAnim {
  const c: Vec = [176, 214];
  const r = 18;
  const mk = (a: number): Pose => {
    const p1: Vec = [c[0] + Math.cos(a) * r, c[1] + Math.sin(a) * r];
    const p2: Vec = [c[0] - Math.cos(a) * r, c[1] - Math.sin(a) * r];
    return {
      hip: [120, 146],
      tr: 38,
      ankle: p1,
      ankle2: p2,
      kb: -1,
      hand: [196, 128],
      eb: 1,
      ft: 10,
      hold: 0,
    };
  };
  const keys = [0, 1, 2, 3, 4, 5, 6, 7].map((i) => mk((i * Math.PI) / 4));
  return side(
    keys,
    [
      { t: "circle", c: [96, 214], r: 34 },
      { t: "circle", c: [250, 214], r: 34 },
      { t: "line", a: [96, 214], b: [136, 130], w: 4 },
      { t: "line", a: [136, 130], b: [200, 132], w: 4 },
      { t: "line", a: [136, 130], b: [176, 214], w: 4 },
      { t: "line", a: [176, 214], b: [96, 214], w: 4 },
      { t: "line", a: [200, 132], b: [250, 214], w: 4 },
      { t: "line", a: [196, 126], b: [206, 126], w: 5 },
      { t: "line", a: [112, 136], b: [130, 136], w: 6 },
      { t: "circle", c, r: 4, fill: true },
    ],
    120
  );
}

export function rowingMachine(): SideAnim {
  const catchP: Pose = { hip: [150, 204], tr: 36, ankle: [236, 236], kb: -1, hand: [226, 190], eb: 1, hold: 100 };
  const finish: Pose = { hip: [118, 204], tr: -18, ankle: [236, 236], kb: -1, hand: [160, 156], eb: -1, hold: 100 };
  return side(
    [catchP, finish],
    [
      { t: "line", a: [80, 218], b: [300, 218], w: 5 },
      { t: "rect", x: 232, y: 214, w: 14, h: 28, r: 3 },
      { t: "circle", c: [300, 204], r: 22 },
      { t: "cable", from: [292, 204] },
    ],
    1100
  );
}

export function stairClimber(): SideAnim {
  const mk = (a: number): Pose => ({
    hip: [170, 118 + Math.abs(Math.sin(a)) * -6],
    tr: 6,
    ankle: [196, 208 + Math.sin(a) * 18],
    ankle2: [150, 208 - Math.sin(a) * 18],
    kb: -1,
    hand: [236, 126],
    eb: 1,
    hold: 0,
  });
  const keys = [0, 1, 2, 3, 4, 5, 6, 7].map((i) => mk((i * Math.PI) / 4));
  return side(
    keys,
    [
      { t: "line", a: [236, 126], b: [236, 232], w: 5 },
      { t: "rect", x: 176, y: 224, w: 52, h: 10, r: 3 },
      { t: "rect", x: 132, y: 224, w: 36, h: 10, r: 3 },
    ],
    140
  );
}

export function jumpRope(): FrontAnim {
  const mk = (jump: number): FrontPose => ({ hipY: 141 - jump, ua: 58, fa: 70, th: 4, sn: 4, hold: 80 });
  return { view: "front", keys: [mk(0), mk(14), mk(0)], props: [], moveMs: 170 };
}

// ───────────────────────── front-view moves ─────────────────────────

type FrontPose = import("./scenes").FrontPose;

const front = (keys: FrontPose[], held?: HeldKind, props: Prop[] = [], moveMs = 1000): FrontAnim => ({
  view: "front",
  keys,
  props,
  moveMs,
  held,
});

const FP = (o: Partial<FrontPose> & Pick<FrontPose, "ua" | "fa">): FrontPose => ({ hipY: 141, th: 4, sn: 4, hold: 160, ...o });

export function lateralRaise(o: { kind: HeldKind }): FrontAnim {
  return front([FP({ ua: 6, fa: 6 }), FP({ ua: 88, fa: 86 })], o.kind);
}

export function rearDeltFly(): FrontAnim {
  return front([FP({ ua: 8, fa: 8, lean: 0 }), FP({ ua: 88, fa: 86 })], "dumbbell");
}

export function shrug(o: { kind: HeldKind }): FrontAnim {
  return front([FP({ ua: 4, fa: 4, sh: 0 }), FP({ ua: 4, fa: 4, sh: -9 })], o.kind, [], 700);
}

export function pullApart(): FrontAnim {
  return front([FP({ ua: 88, fa: 86, hold: 100 }), FP({ ua: 92, fa: 118, hold: 100 })], "handle", [], 900);
}

export function hipMachine(o: { abduct: boolean }): FrontAnim {
  const open = FP({ ua: 30, fa: 30, th: 34, sn: 34 });
  const closed = FP({ ua: 30, fa: 30, th: 8, sn: 8 });
  return front(o.abduct ? [closed, open] : [open, closed]);
}

export function lateralWalk(): FrontAnim {
  return front([FP({ ua: 20, fa: 20, th: 4, sn: 4 }), FP({ ua: 20, fa: 20, th: 22, sn: 22, hipY: 146 })], undefined, [], 700);
}

export function sidePlank(): SideAnim {
  const toe: Vec = [60, 246];
  const a = plankPose(206, toe, undefined, { ua: 0, fa: 90, hold: 600 });
  const b = plankPose(203, toe, undefined, { ua: 0, fa: 90, hold: 600 });
  return side([a, b], [], 1600);
}

/** Not available: callers fall back to the anatomical muscle map. */
export const NONE = null;
export type { Anim };
