import type { MuscleGroup } from "@anvil/shared";
import * as A from "./archetypes";
import type { Anim, Region } from "./scenes";

export interface ExerciseLike {
  slug?: string | null;
  name: string;
  primaryMuscle?: MuscleGroup | string | null;
  equipment?: string | null;
}

const SLUG: Record<string, () => Anim> = {
  "barbell-bench-press": () => A.benchPress({ kind: "barbell" }),
  "incline-barbell-bench-press": () => A.benchPress({ kind: "barbell", incline: true }),
  "decline-barbell-bench-press": () => A.benchPress({ kind: "barbell" }),
  "close-grip-bench-press": () => A.benchPress({ kind: "barbell" }),
  "dumbbell-bench-press": () => A.benchPress({ kind: "dumbbell" }),
  "incline-dumbbell-press": () => A.benchPress({ kind: "dumbbell", incline: true }),
  "smith-machine-bench-press": () => A.benchPress({ kind: "barbell", rails: true }),
  "smith-machine-incline-press": () => A.benchPress({ kind: "barbell", incline: true, rails: true }),
  "dumbbell-flyes": () => A.flyLying(),
  "cable-crossover": () => A.cableFly({}),
  "low-to-high-cable-fly": () => A.cableFly({ low: true }),
  "machine-chest-press": () => A.seatedPressForward({}),
  "pec-deck-machine": () => A.seatedPressForward({ fly: true }),
  "push-up": () => A.pushUp(),
  "diamond-push-up": () => A.pushUp(),
  "chest-dip": () => A.dip({ lean: 22 }),
  "tricep-dip": () => A.dip({ lean: 4 }),
  "pull-up": () => A.pullUp({}),
  "chin-up": () => A.pullUp({}),
  "assisted-pull-up": () => A.pullUp({ assisted: true }),
  "dead-hang": () => A.deadHang(),
  "lat-pulldown": () => A.pulldown({}),
  "close-grip-lat-pulldown": () => A.pulldown({}),
  "straight-arm-cable-pulldown": () => A.pulldown({ straightArm: true }),
  "barbell-bent-over-row": () => A.barbellRow({ kind: "barbell" }),
  "pendlay-row": () => A.barbellRow({ kind: "barbell", pendlay: true }),
  "t-bar-row": () => A.barbellRow({ kind: "plate", tbar: true }),
  "meadows-row": () => A.barbellRow({ kind: "barbell", tbar: true }),
  "single-arm-dumbbell-row": () => A.dumbbellRow({}),
  "chest-supported-dumbbell-row": () => A.dumbbellRow({ supported: true }),
  "seated-cable-row": () => A.seatedRow({}),
  "machine-high-row": () => A.seatedRow({ machine: true }),
  "cable-single-arm-row": () => A.singleArmCableRow(),
  "face-pull": () => A.facePull(),
  "inverted-row": () => A.invertedRow(),
  "dumbbell-pullover": () => A.pullover(),
  "conventional-deadlift": () => A.deadlift({}),
  "trap-bar-deadlift": () => A.deadlift({ kind: "plate" }),
  "sumo-deadlift": () => A.deadlift({ sumo: true }),
  "romanian-deadlift": () => A.hinge({}),
  "dumbbell-romanian-deadlift": () => A.hinge({ kind: "dumbbell" }),
  "good-morning": () => A.hinge({ goodMorning: true }),
  "back-extension": () => A.backExtension(),
  "barbell-shrug": () => A.shrug({ kind: "barbell" }),
  "dumbbell-shrug": () => A.shrug({ kind: "dumbbell" }),
  "barbell-overhead-press": () => A.overheadPress({ kind: "barbell" }),
  "seated-dumbbell-shoulder-press": () => A.overheadPress({ kind: "dumbbell", seated: true }),
  "arnold-press": () => A.overheadPress({ kind: "dumbbell", seated: true, arnold: true }),
  "machine-shoulder-press": () => A.overheadPress({ kind: "handle", seated: true }),
  "dumbbell-lateral-raise": () => A.lateralRaise({ kind: "dumbbell" }),
  "cable-lateral-raise": () => A.lateralRaise({ kind: "handle" }),
  "rear-delt-fly-machine": () => A.rearDeltFly(),
  "bent-over-rear-delt-raise": () => A.rearDeltFly(),
  "front-plate-raise": () => A.frontRaise(),
  "upright-row": () => A.uprightRow(),
  "barbell-bicep-curl": () => A.curl({ kind: "barbell" }),
  "ez-bar-curl": () => A.curl({ kind: "ez" }),
  "dumbbell-bicep-curl": () => A.curl({ kind: "dumbbell" }),
  "hammer-curl": () => A.curl({ kind: "dumbbell", hammer: true }),
  "cable-bicep-curl": () => A.curl({ kind: "handle", cable: true }),
  "incline-dumbbell-curl": () => A.inclineCurl(),
  "preacher-curl": () => A.preacherCurl({ kind: "ez" }),
  "machine-bicep-curl": () => A.preacherCurl({ kind: "handle" }),
  "concentration-curl": () => A.concentrationCurl(),
  "bayesian-cable-curl": () => A.bayesianCurl(),
  "wrist-curl": () => A.wristCurl(),
  "tricep-rope-pushdown": () => A.pushdown({}),
  "tricep-bar-pushdown": () => A.pushdown({}),
  "machine-tricep-extension": () => A.pushdown({ seated: true }),
  "overhead-cable-tricep-extension": () => A.overheadExtension({ kind: "handle", cable: true }),
  "single-arm-overhead-dumbbell-extension": () => A.overheadExtension({ kind: "dumbbell" }),
  "skull-crusher": () => A.skullCrusher(),
  "dumbbell-kickback": () => A.kickback(),
  "barbell-back-squat": () => A.squat({}),
  "barbell-front-squat": () => A.squat({ front: true }),
  "smith-machine-squat": () => A.squat({ rails: true }),
  "goblet-squat": () => A.squat({ goblet: true, kind: "kettlebell" }),
  "hack-squat": () => A.squat({ hack: true }),
  "leg-press": () => A.legPress(),
  "leg-extension": () => A.legExtension(),
  "lying-leg-curl": () => A.legCurlLying(),
  "seated-leg-curl": () => A.legCurlSeated(),
  "bulgarian-split-squat": () => A.lunge({ bulgarian: true }),
  "walking-lunge": () => A.lunge({}),
  "reverse-lunge": () => A.lunge({ kind: "barbell" }),
  "kettlebell-goblet-lunge": () => A.lunge({ kind: "kettlebell" }),
  "step-up": () => A.stepUp(),
  "barbell-hip-thrust": () => A.hipThrust({ bar: true }),
  "smith-machine-hip-thrust": () => A.hipThrust({ bar: true, rails: true }),
  "glute-bridge": () => A.gluteBridge(),
  "cable-glute-kickback": () => A.gluteKickback(),
  "kettlebell-swing": () => A.kettlebellSwing(),
  "hip-adduction-machine": () => A.hipMachine({ abduct: false }),
  "hip-abduction-machine": () => A.hipMachine({ abduct: true }),
  "banded-lateral-walk": () => A.lateralWalk(),
  "banded-pull-apart": () => A.pullApart(),
  "standing-calf-raise": () => A.calfRaise({}),
  "seated-calf-raise": () => A.calfRaise({ seated: true }),
  "nordic-hamstring-curl": () => A.nordicCurl(),
  "wall-sit": () => A.wallSit(),
  plank: () => A.plank(),
  "side-plank": () => A.sidePlank(),
  "hanging-leg-raise": () => A.hangingLegRaise(),
  "cable-crunch": () => A.cableCrunch(),
  "ab-wheel-rollout": () => A.abWheel(),
  "russian-twist": () => A.russianTwist(),
  "cable-woodchopper": () => A.woodChop(),
  "pallof-press": () => A.pallof(),
  "dead-bug": () => A.deadBug(),
  burpee: () => A.burpee(),
  "barbell-clean-and-press": () => A.cleanAndPress(),
  "farmers-walk": () => A.walkCycle({ weights: true }),
  walking: () => A.walkCycle({}),
  hiking: () => A.walkCycle({}),
  "treadmill-run": () => A.walkCycle({ run: true }),
  "outdoor-run": () => A.walkCycle({ run: true }),
  "outdoor-cycling": () => A.cycling(),
  "stationary-cycling": () => A.cycling(),
  "assault-bike": () => A.cycling(),
  "rowing-machine": () => A.rowingMachine(),
  "stair-climber": () => A.stairClimber(),
  "jump-rope": () => A.jumpRope(),
};

/** Name-based fallback for custom or imported exercises. Order matters: first match wins. */
const NAME_RULES: Array<[RegExp, () => Anim]> = [
  [/push[- ]?up|press[- ]?up/, () => A.pushUp()],
  [/plank/, () => A.plank()],
  [/pull[- ]?up|chin[- ]?up/, () => A.pullUp({})],
  [/pulldown|pull[- ]down/, () => A.pulldown({})],
  [/inverted row/, () => A.invertedRow()],
  [/face pull/, () => A.facePull()],
  [/row/, () => A.barbellRow({ kind: "barbell" })],
  [/dip/, () => A.dip({ lean: 12 })],
  [/skull|lying.*extension/, () => A.skullCrusher()],
  [/pushdown|push-down|pressdown/, () => A.pushdown({})],
  [/kickback/, () => A.kickback()],
  [/(overhead|french).*(extension|press)|tricep.*extension/, () => A.overheadExtension({ kind: "dumbbell" })],
  [/hammer|curl/, () => A.curl({ kind: "dumbbell" })],
  [/lateral raise|side raise/, () => A.lateralRaise({ kind: "dumbbell" })],
  [/front raise/, () => A.frontRaise()],
  [/rear delt|reverse fly|reverse pec/, () => A.rearDeltFly()],
  [/shrug/, () => A.shrug({ kind: "dumbbell" })],
  [/upright row/, () => A.uprightRow()],
  [/shoulder press|overhead press|military|arnold|push press/, () => A.overheadPress({ kind: "barbell" })],
  [/fly|flye|crossover|pec deck/, () => A.flyLying()],
  [/incline.*press/, () => A.benchPress({ kind: "dumbbell", incline: true })],
  [/bench|chest press|floor press/, () => A.benchPress({ kind: "barbell" })],
  [/hip thrust|glute bridge|bridge/, () => A.hipThrust({ bar: true })],
  [/leg press/, () => A.legPress()],
  [/leg extension/, () => A.legExtension()],
  [/leg curl|hamstring curl/, () => A.legCurlLying()],
  [/calf/, () => A.calfRaise({})],
  [/lunge|split squat/, () => A.lunge({})],
  [/step[- ]?up/, () => A.stepUp()],
  [/squat/, () => A.squat({})],
  [/deadlift|rdl|good morning/, () => A.hinge({})],
  [/swing/, () => A.kettlebellSwing()],
  [/clean|snatch|thruster/, () => A.cleanAndPress()],
  [/back extension|hyperextension/, () => A.backExtension()],
  [/crunch|sit[- ]?up/, () => A.cableCrunch()],
  [/leg raise|knee raise|toes to bar/, () => A.hangingLegRaise()],
  [/twist|chop/, () => A.russianTwist()],
  [/dead bug|bird dog/, () => A.deadBug()],
  [/rollout|ab wheel/, () => A.abWheel()],
  [/burpee/, () => A.burpee()],
  [/run|jog|sprint/, () => A.walkCycle({ run: true })],
  [/walk|hike|carry/, () => A.walkCycle({})],
  [/cycl|bike|spin/, () => A.cycling()],
  [/rowing|ergometer/, () => A.rowingMachine()],
  [/stair|step mill/, () => A.stairClimber()],
  [/jump rope|skipping/, () => A.jumpRope()],
];

const cache = new Map<string, Anim | null>();

/** Our own animation for an exercise, or null when we have none (callers then show the muscle map). */
export function animationFor(ex: ExerciseLike): Anim | null {
  const key = `${ex.slug ?? ""}|${ex.name}`;
  if (cache.has(key)) return cache.get(key) ?? null;
  let out: Anim | null = null;
  const slug = ex.slug ?? undefined;
  const derived = ex.name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  if (slug && SLUG[slug]) out = SLUG[slug]();
  else if (SLUG[derived]) out = SLUG[derived]();
  else {
    const n = ex.name.toLowerCase();
    for (const [re, make] of NAME_RULES) {
      if (re.test(n)) {
        out = make();
        break;
      }
    }
  }
  cache.set(key, out);
  return out;
}

export const hasAnimation = (ex: ExerciseLike) => animationFor(ex) !== null;

/** Which part of the mannequin to highlight for a primary muscle. */
export function regionFor(muscle?: string | null): Region {
  switch (muscle) {
    case "biceps":
    case "triceps":
    case "forearms":
    case "shoulders":
      return "arms";
    case "quads":
    case "hamstrings":
    case "glutes":
    case "calves":
    case "adductors":
    case "abductors":
      return "legs";
    default:
      return "trunk";
  }
}

export const SLUGS_WITH_ANIMATION = Object.keys(SLUG);
