/**
 * How the parts of a build stand to each other: their solids share volume, touch, or stand a little apart.
 * Made for parts that come apart or move, where what a build looks like says nothing of a 0.2 mm gap that
 * a print closes, or of a pin that sits inside its bore. Measured on the built triangles with Manifold, so
 * smooth bodies count as much as exact solids.
 */
import type { Manifold, ManifoldToplevel } from 'manifold-3d';
import { toManifold } from '../studio/tools/solid';

type V3 = [number, number, number];

export interface Body {
	name: string;
	min: V3;
	max: V3;
	triangles: Float32Array;
}

export interface Contact {
	a: string;
	b: string;
	kind: 'overlap' | 'touch' | 'gap';
	/** mm³ the first overlapping copies share for an overlap, the smallest mm between them for a gap. */
	amount: number;
}

/** Parts further apart than this have nothing to do with each other. */
const NEAR_MM = 2;
/** Nearer than this they touch: the facets of round faces stand this far off the true surface. */
const TOUCH_MM = 0.02;
/** Less common volume than this is two faces meeting, not an overlap. */
const SHARED_MM3 = 0.5;
/** Printed in one piece, parts nearer than this fuse; a part that moves needs 0.3–0.5 mm. */
const FUSE_MM = 0.3;
const LINE_MAX = 12;

const mm = (v: number) => String(Math.round(v * 10) / 10);
const boxGap = (p: Body, q: Body) => Math.hypot(...[0, 1, 2].map((k) => Math.max(0, p.min[k] - q.max[k], q.min[k] - p.max[k])));

/**
 * Each pair of differently named parts within NEAR_MM, once a pair: copies under one name (four legs)
 * are one part. An overlap wins over a touch, a touch over a gap, and a gap keeps its smallest width.
 * Pairs left when `budgetMs` runs out are not measured, and `complete` says so. `touchMm` is how far
 * facets may stand off the true surfaces: two round faces that touch, meshed, stand up to twice the
 * meshing tolerance apart.
 */
export function contacts(mf: ManifoldToplevel, bodies: Body[], { budgetMs = 3000, touchMm = TOUCH_MM } = {}): { contacts: Contact[]; complete: boolean } {
	const until = Date.now() + budgetMs;
	const solids = new Map<number, Manifold>();
	const solid = (i: number) => {
		if (!solids.has(i)) solids.set(i, toManifold(mf, bodies[i].triangles).solid);
		return solids.get(i)!;
	};
	const found = new Map<string, Contact>();
	const rank = { overlap: 2, touch: 1, gap: 0 };
	try {
		for (let i = 0; i < bodies.length; i++) {
			for (let j = i + 1; j < bodies.length; j++) {
				const [p, q] = [bodies[i], bodies[j]];
				if (p.name === q.name || boxGap(p, q) > NEAR_MM) continue;
				const key = [p.name, q.name].sort().join('\n');
				// an overlap is the most there is to say of a pair: 64 more keys sunk in a laptop's base add nothing
				if (found.get(key)?.kind === 'overlap') continue;
				if (Date.now() > until) return { contacts: [...found.values()], complete: false };
				const common = solid(i).intersect(solid(j));
				const shared = common.volume();
				common.delete();
				const gap = shared > SHARED_MM3 ? 0 : solid(i).minGap(solid(j), NEAR_MM);
				if (shared <= SHARED_MM3 && gap >= NEAR_MM) continue;
				const kind = shared > SHARED_MM3 ? 'overlap' : gap <= touchMm ? 'touch' : 'gap';
				const amount = kind === 'overlap' ? shared : kind === 'gap' ? gap : 0;
				const had = found.get(key);
				if (!had || rank[kind] > rank[had.kind]) found.set(key, { a: p.name, b: q.name, kind, amount });
				else if (had.kind === 'gap') had.amount = Math.min(had.amount, amount);
			}
		}
		return { contacts: [...found.values()], complete: true };
	} finally {
		for (const s of solids.values()) s.delete();
	}
}

/** The contacts as one line of the report a model reads after a build. */
export function contactLine(list: Contact[]): string {
	if (!list.length) return '';
	const said = list.slice(0, LINE_MAX).map(({ a, b, kind, amount }) => `${a}–${b} ${kind === 'touch' ? 'touch' : kind === 'gap' ? `gap ${mm(amount)} mm` : `overlap ${Math.round(amount)} mm³`}`);
	return `contacts ${said.join(', ')}${list.length > LINE_MAX ? `, and ${list.length - LINE_MAX} more` : ''}`;
}

/** A gap so thin a print closes it: parts meant to move come out as one. */
export function contactWarnings(list: Contact[]): string[] {
	return list
		.filter((c) => c.kind === 'gap' && c.amount < FUSE_MM)
		.map((c) => `«${c.a}» and «${c.b}» are ${mm(c.amount)} mm apart: printed in one piece they fuse. A part that moves needs 0.3–0.5 mm; one meant to be fixed can touch.`);
}
