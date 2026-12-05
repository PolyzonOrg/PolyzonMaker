/**
 * Parts that move: a lid on a hinge turns, a drawer slides. A program says how (`.turns`, `.slides`), the part
 * stands as built at the start of its travel, and the build takes it through the whole travel against every
 * other part: where it first runs into one, and how near it passes. What a still picture cannot show.
 */
import type { Manifold, ManifoldToplevel } from 'manifold-3d';
import { toManifold } from '../studio/tools/solid';
import type { Body } from './contacts';

type V3 = [number, number, number];
type Mat4 = [number, number, number, number, number, number, number, number, number, number, number, number, number, number, number, number];

/** A turn of `from`..`to` degrees about `axis` through `pivot` (0 is the part as built), or a slide by `by` mm. */
export type Motion = { kind: 'turn'; axis: V3; pivot: V3; from: number; to: number } | { kind: 'slide'; by: V3 };

export interface MovingBody extends Body {
	motion?: Motion;
}

export interface Travel {
	name: string;
	motion: Motion;
	/** Where the part first runs into another, nearest the start: degrees of a turn, mm of a slide. */
	hit: { other: string; at: number; volume: number } | null;
	/** The nearest it comes to another part on its way, when that is under 2 mm and not where it starts. */
	closest: { other: string; gap: number; at: number } | null;
}

const NEAR_MM = 2;
const TOUCH_MM = 0.02;
const SHARED_MM3 = 0.5;
/** A pin the part turns about shares as much at every pose, give or take its facets. */
const SHARED_SLACK = 0.05;
const FUSE_MM = 0.3;
const TURN_STEP_DEG = 5;
const SLIDE_STEPS = 40;

const mm = (v: number) => String(Math.round(v * 10) / 10);
const axisName = (v: V3) => (['x', 'y', 'z'] as const).find((_, i) => Math.abs(Math.abs(v[i]) - 1) < 1e-9 && v[i] > 0) ?? v.map((k) => mm(k)).join(',');

/** A vector turned by `deg` about a unit `axis` (Rodrigues). */
export function rotation(axis: V3, deg: number): (v: V3) => V3 {
	const length = Math.hypot(...axis) || 1;
	const [x, y, z] = axis.map((k) => k / length);
	const [c, s] = [Math.cos((deg * Math.PI) / 180), Math.sin((deg * Math.PI) / 180)];
	const t = 1 - c;
	const m = [t * x * x + c, t * x * y - s * z, t * x * z + s * y, t * x * y + s * z, t * y * y + c, t * y * z - s * x, t * x * z - s * y, t * y * z + s * x, t * z * z + c];
	return (v) => [m[0] * v[0] + m[1] * v[1] + m[2] * v[2], m[3] * v[0] + m[4] * v[1] + m[5] * v[2], m[6] * v[0] + m[7] * v[1] + m[8] * v[2]];
}

/** The part's pose at `at` (degrees of a turn, mm of a slide) as a column-major 4×4, as Manifold and three.js take it. */
export function poseMatrix(motion: Motion, at: number): Mat4 {
	if (motion.kind === 'slide') {
		const length = Math.hypot(...motion.by) || 1;
		const [x, y, z] = motion.by.map((k) => (k / length) * at);
		return [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, x, y, z, 1];
	}
	const turn = rotation(motion.axis, at);
	const [a, b, c] = [turn([1, 0, 0]), turn([0, 1, 0]), turn([0, 0, 1])];
	const p = motion.pivot;
	const moved = turn(p);
	return [...a, 0, ...b, 0, ...c, 0, p[0] - moved[0], p[1] - moved[1], p[2] - moved[2], 1] as Mat4;
}

/** Where the travel is looked at, the start first and then outward from it. */
function poses(motion: Motion): number[] {
	if (motion.kind === 'slide') {
		const length = Math.hypot(...motion.by);
		return Array.from({ length: SLIDE_STEPS + 1 }, (_, i) => (length * i) / SLIDE_STEPS);
	}
	const { from, to } = motion;
	const steps = Math.max(1, Math.ceil(Math.abs(to - from) / TURN_STEP_DEG));
	const all = Array.from({ length: steps + 1 }, (_, i) => from + ((to - from) * i) / steps);
	return [0, ...all.filter((a) => Math.abs(a) > 1e-9).sort((p, q) => Math.abs(p) - Math.abs(q))];
}

/** Each moving part through its travel against every differently named part it comes near. */
export function travels(mf: ManifoldToplevel, bodies: MovingBody[], { budgetMs = 3000, touchMm = TOUCH_MM } = {}): Travel[] {
	const until = Date.now() + budgetMs;
	const solids = new Map<number, Manifold>();
	const solid = (i: number) => {
		if (!solids.has(i)) solids.set(i, toManifold(mf, bodies[i].triangles).solid);
		return solids.get(i)!;
	};
	const out: Travel[] = [];
	try {
		bodies.forEach((body, i) => {
			const motion = body.motion;
			if (!motion) return;
			const travel: Travel = { name: body.name, motion, hit: null, closest: null };
			out.push(travel);
			const others = bodies.flatMap((o, j) => (o.name === body.name ? [] : [j]));
			const atStart = new Map<number, number>();
			for (const at of poses(motion)) {
				if (Date.now() > until || travel.hit) break;
				const moved = solid(i).transform(poseMatrix(motion, at));
				const { min, max } = moved.boundingBox();
				for (const j of others) {
					const o = bodies[j];
					if ([0, 1, 2].some((k) => min[k] > o.max[k] + NEAR_MM || o.min[k] > max[k] + NEAR_MM)) continue;
					const common = moved.intersect(solid(j));
					const shared = common.volume();
					common.delete();
					if (at === 0) atStart.set(j, shared);
					const base = atStart.get(j) ?? 0;
					if (shared > base + SHARED_MM3 + SHARED_SLACK * base) {
						travel.hit = { other: o.name, at, volume: shared - base };
						break;
					}
					if (at === 0 || base > SHARED_MM3) continue;
					const gap = moved.minGap(solid(j), NEAR_MM);
					if (gap > touchMm && gap < NEAR_MM && (!travel.closest || gap < travel.closest.gap)) travel.closest = { other: o.name, gap, at };
				}
				moved.delete();
			}
		});
		return out;
	} finally {
		for (const s of solids.values()) s.delete();
	}
}

const said = (m: Motion) => (m.kind === 'turn' ? `turns ${m.from}..${m.to}° about ${axisName(m.axis)}` : `slides ${mm(Math.hypot(...m.by))} mm`);
const where = (m: Motion, at: number) => (m.kind === 'turn' ? `at ${Math.round(at)}°` : `after ${mm(at)} mm`);

/** The travels as one line of the report a model reads after a build. */
export function travelLine(list: Travel[]): string {
	if (!list.length) return '';
	const each = list.map(({ name, motion, hit, closest }) => `${name} ${said(motion)}: ${hit ? `hits ${hit.other} ${where(motion, hit.at)} (${Math.round(hit.volume)} mm³)` : closest ? `clear, closest ${mm(closest.gap)} mm to ${closest.other} ${where(motion, closest.at)}` : 'clear'}`);
	return `motion ${each.join('; ')}`;
}

/** A part that runs into another on its way, or passes so near a print fuses them there. */
export function travelWarnings(list: Travel[]): string[] {
	return list.flatMap(({ name, motion, hit, closest }) => {
		const verb = motion.kind === 'turn' ? `turning ${motion.from}..${motion.to}°` : `sliding ${mm(Math.hypot(...motion.by))} mm`;
		if (hit) return [`«${name}» ${verb} hits «${hit.other}» ${where(motion, hit.at)}: give it room, or let it ${motion.kind === 'turn' ? 'turn' : 'slide'} less.`];
		if (closest && closest.gap < FUSE_MM) return [`«${name}» ${verb} passes ${mm(closest.gap)} mm from «${closest.other}» ${where(motion, closest.at)}: printed in place they fuse there; leave 0.3–0.5 mm.`];
		return [];
	});
}
