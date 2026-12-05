/**
 * How a build prints standing as it does on the bed, the way a slicer meets it (forma checks a model for
 * printing; this is our own take): the faces on the bed, the faces hanging over air steeper than 45° that need
 * supports, short spans a printer bridges, walls too thin for a 0.4 mm nozzle; whether it stands steady; and
 * the side to lay it on when that one needs much less support. Every triangle gets a mark the view colours,
 * and what would spoil a print becomes a note.
 */
import { ON_BED_MM, sides } from '@polyzon/mesh-kit';
import { weld } from '../studio/tools/weld';

/** What a triangle is to the printer, by how bad: the view colours them. */
export const MARK = { fine: 0, bed: 1, bridge: 2, support: 3, thin: 4 } as const;
/** Their colours, by mark: plain grey, the bed's blue, then amber to red as it gets worse. */
export const MARK_COLOR = ['#8d8f94', '#4f8fd6', '#d6b24f', '#e0773a', '#d9463f'] as const;

type V3 = [number, number, number];

/** Thinner than this a 0.4 mm nozzle prints a wall badly or not at all. */
const MIN_WALL_MM = 0.8;
/** Supports worth a word: under this share of the surface and more. */
const SUPPORT_SHARE = 0.08;
/** Thin samples worth a word: this share of a part's and more. */
const THIN_SHARE = 0.03;
/** Ray–triangle tests the wall probe may spend on one build: about a tenth of a second. */
const WALL_BUDGET = 1_000_000;
/**
 * An overhang reaching no further than this, one way or the other, prints without supports: a printer
 * bridges it or lays it out over the edge below.
 * ponytail: the region's box decides, so a narrow ledge held on one side counts too; a slicer's bridge
 * detection (anchored at both ends) if that misleads.
 */
const SHORT_MM = 5;
/** Less than this on the bed is a point or an edge. */
const POINT_MM2 = 4;
/** Taller than this many times its foot is wide, it wobbles on the bed. */
const TALL = 6;

export interface PrintPart {
	name: string;
	triangles: Float32Array;
}

export interface PrintSummary {
	/** mm² lying on the bed */
	bed: number;
	/** Share of the surface that needs supports, 0 to 1. */
	support: number;
	/** The thinnest wall under 0.8 mm the probe met, mm. */
	thinnest: number | null;
	/** Another side down that needs much less support, and how much less (0 to 1). */
	better: { side: string; turn: string; less: number } | null;
}

export interface Printing {
	/** Per part, a mark per triangle. */
	marks: Uint8Array[];
	summary: PrintSummary;
	warnings: string[];
}

const mm = (v: number) => String(Math.round(v * 10) / 10);

/** The one line an agent reads about printing after a build. */
export function printLine(s: PrintSummary): string {
	const support = s.support >= 0.005 ? `needs supports under ${Math.round(s.support * 100)} % of the surface` : 'no supports';
	const better = s.better ? `, ${Math.round(s.better.less * 100)} % less with ${s.better.side} down: ${s.better.turn}` : '';
	const thin = s.thinnest === null ? '' : `, thinnest wall ${mm(s.thinnest)} mm`;
	return `print: on the bed ${Math.round(s.bed)} mm², ${support}${better}${thin}`;
}

export function printing(parts: PrintPart[]): Printing {
	let low = Infinity;
	let high = -Infinity;
	for (const { triangles } of parts)
		for (let i = 2; i < triangles.length; i += 3) {
			low = Math.min(low, triangles[i]);
			high = Math.max(high, triangles[i]);
		}
	const marks = parts.map((p) => new Uint8Array(p.triangles.length / 9));
	const foot: number[] = [];
	let area = 0;
	let bed = 0;
	let support = 0;
	let under: [number, number] = [Infinity, -Infinity];
	// the middle of the mass: tetrahedra from the origin to each face, signed
	let mass = 0;
	const middle = [0, 0];
	parts.forEach(({ triangles: tris }, p) => {
		const over: number[] = [];
		for (let t = 0; t < tris.length / 9; t++) {
			const o = t * 9;
			const ax = tris[o], ay = tris[o + 1], az = tris[o + 2], bx = tris[o + 3], by = tris[o + 4], bz = tris[o + 5], cx = tris[o + 6], cy = tris[o + 7], cz = tris[o + 8];
			const nx = (by - ay) * (cz - az) - (bz - az) * (cy - ay);
			const ny = (bz - az) * (cx - ax) - (bx - ax) * (cz - az);
			const nz = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);
			const len = Math.sqrt(nx * nx + ny * ny + nz * nz);
			const v = (ax * (by * cz - bz * cy) + ay * (bz * cx - bx * cz) + az * (bx * cy - by * cx)) / 6;
			mass += v;
			middle[0] += (v * (ax + bx + cx)) / 4;
			middle[1] += (v * (ay + by + cy)) / 4;
			area += len / 2;
			if (len === 0 || nz / len > -Math.SQRT1_2) continue;
			if (nz / len < -0.999 && Math.max(az, bz, cz) - low < ON_BED_MM) {
				marks[p][t] = MARK.bed;
				bed += len / 2;
				foot.push(ax, ay, bx, by, cx, cy);
			} else over.push(t);
		}
		for (const region of regions(tris, over)) {
			const box = [Infinity, Infinity, -Infinity, -Infinity];
			for (const t of region)
				for (let c = 0; c < 9; c += 3) {
					box[0] = Math.min(box[0], tris[t * 9 + c]);
					box[1] = Math.min(box[1], tris[t * 9 + c + 1]);
					box[2] = Math.max(box[2], tris[t * 9 + c]);
					box[3] = Math.max(box[3], tris[t * 9 + c + 1]);
				}
			const short = Math.min(box[2] - box[0], box[3] - box[1]) <= SHORT_MM;
			for (const t of region) {
				marks[p][t] = short ? MARK.bridge : MARK.support;
				if (short) continue;
				support += triangleArea(tris, t);
				for (let c = 2; c < 9; c += 3) under = [Math.min(under[0], tris[t * 9 + c]), Math.max(under[1], tris[t * 9 + c])];
			}
		}
	});
	const warnings: string[] = [];
	const share = area > 0 ? support / area : 0;
	const better = share >= SUPPORT_SHARE ? betterSide(parts, area) : null;
	if (share >= SUPPORT_SHARE) {
		warnings.push(
			`For printing: about ${Math.round(share * 100)} % of the surface overhangs more than 45° over air (Z ${mm(under[0] - low)}–${mm(under[1] - low)} mm) and needs supports.` +
				(better ? ` With its ${better.side} side down it needs about ${Math.round(better.less * 100)} % less: ${better.turn}.` : ' A 45° slope under an overhang prints without them.')
		);
	}
	warnings.push(...standing(foot, bed, mass > 0 ? [middle[0] / mass, middle[1] / mass] : null, high - low));
	const thin = walls(parts, marks);
	warnings.push(...thin.warnings);
	return { marks, summary: { bed, support: share, thinnest: thin.thinnest, better }, warnings };
}

function triangleArea(tris: Float32Array, t: number) {
	const o = t * 9;
	const u = [tris[o + 3] - tris[o], tris[o + 4] - tris[o + 1], tris[o + 5] - tris[o + 2]];
	const v = [tris[o + 6] - tris[o], tris[o + 7] - tris[o + 1], tris[o + 8] - tris[o + 2]];
	return Math.hypot(u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]) / 2;
}

/** Overhanging triangles that share corners, together: one overhang each. */
function regions(tris: Float32Array, over: number[]): number[][] {
	if (!over.length) return [];
	const { indices, positions } = weld(tris, 1e-3);
	const parent = Int32Array.from({ length: positions.length / 3 }, (_, i) => i);
	const find = (i: number): number => {
		while (parent[i] !== i) i = parent[i] = parent[parent[i]];
		return i;
	};
	for (const t of over) for (let c = 1; c < 3; c++) parent[find(indices[t * 3 + c])] = find(indices[t * 3]);
	const groups = new Map<number, number[]>();
	for (const t of over) {
		const root = find(indices[t * 3]);
		const group = groups.get(root);
		if (group) group.push(t);
		else groups.set(root, [t]);
	}
	return [...groups.values()];
}

/** The side down with much less support than now, as a turn the program can make. */
function betterSide(parts: PrintPart[], area: number): PrintSummary['better'] {
	const all = new Float32Array(parts.reduce((n, p) => n + p.triangles.length, 0));
	parts.reduce((at, p) => (all.set(p.triangles, at), at + p.triangles.length), 0);
	const list = sides(all);
	const now = list[0];
	const best = list.filter((s) => s.flat >= POINT_MM2).sort((a, b) => a.overhang - 2 * a.flat - (b.overhang - 2 * b.flat))[0];
	// sides() counts short spans as overhang too: compared with its own count for the side down now
	if (!best || best === now || best.overhang > now.overhang / 2 || now.overhang - best.overhang < SUPPORT_SHARE * area) return null;
	const [x, y, z] = best.dir;
	const axis = x ? 'y' : 'x';
	const turn = z ? `turn(180, 'x')` : `turn(${(x || -y) > 0 ? 90 : -90}, '${axis}')`;
	return { side: `${[x, y, z].some((v) => v > 0) ? '+' : '-'}${'xyz'[[x, y, z].findIndex((v) => v !== 0)]}`, turn, less: 1 - best.overhang / now.overhang };
}

/** Whether it stands: on a point, tipping over, or tall on a narrow foot. */
function standing(foot: number[], bed: number, middle: [number, number] | null, height: number): string[] {
	if (bed < POINT_MM2) return [`For printing: it touches the bed with only ${mm(bed)} mm², a point or an edge. Lay it on a flat side, cut a flat under it, or print it on a raft.`];
	const hull = convexHull(foot);
	if (middle && outside(hull, middle) > 0.5) return [`For printing: it would tip over: the middle of its mass (X ${mm(middle[0])}, Y ${mm(middle[1])}) is outside the foot it stands on. Widen the foot or lay it on another side.`];
	const xs = hull.map((p) => p[0]);
	const ys = hull.map((p) => p[1]);
	const width = Math.min(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys));
	if (height > TALL * width) return [`For printing: ${mm(height)} mm tall on a foot ${mm(width)} mm wide, it may wobble or come off the bed. A brim or a wider foot holds it.`];
	return [];
}

/** Monotone chain: the hull of the foot's points, counterclockwise. */
function convexHull(flat: number[]): [number, number][] {
	const points = [...new Map(Array.from({ length: flat.length / 2 }, (_, i) => [`${flat[i * 2]},${flat[i * 2 + 1]}`, [flat[i * 2], flat[i * 2 + 1]] as [number, number]])).values()].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
	if (points.length < 3) return points;
	const cross = (o: number[], a: number[], b: number[]) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
	const half = (list: [number, number][]) => {
		const out: [number, number][] = [];
		for (const p of list) {
			while (out.length >= 2 && cross(out[out.length - 2], out[out.length - 1], p) <= 0) out.pop();
			out.push(p);
		}
		return out.slice(0, -1);
	};
	return [...half(points), ...half([...points].reverse())];
}

/** How far a point is outside a counterclockwise hull, mm; 0 or less inside. */
function outside(hull: [number, number][], [x, y]: [number, number]): number {
	if (hull.length < 3) return Infinity;
	return Math.max(
		...hull.map(([ax, ay], i) => {
			const [bx, by] = hull[(i + 1) % hull.length];
			const len = Math.hypot(bx - ax, by - ay) || 1;
			return -((bx - ax) * (y - ay) - (by - ay) * (x - ax)) / len;
		})
	);
}

/** How far a ray goes before it meets a triangle (Möller–Trumbore), Infinity when it meets none; nothing made per test. */
export function rayDistance(tris: Float32Array, [ox, oy, oz]: V3, [dx, dy, dz]: V3): number {
	let best = Infinity;
	for (let o = 0; o < tris.length; o += 9) {
		const ax = tris[o], ay = tris[o + 1], az = tris[o + 2];
		const e1x = tris[o + 3] - ax, e1y = tris[o + 4] - ay, e1z = tris[o + 5] - az;
		const e2x = tris[o + 6] - ax, e2y = tris[o + 7] - ay, e2z = tris[o + 8] - az;
		const px = dy * e2z - dz * e2y, py = dz * e2x - dx * e2z, pz = dx * e2y - dy * e2x;
		const det = e1x * px + e1y * py + e1z * pz;
		if (det > -1e-12 && det < 1e-12) continue;
		const inv = 1 / det;
		const sx = ox - ax, sy = oy - ay, sz = oz - az;
		const u = (sx * px + sy * py + sz * pz) * inv;
		if (u < 0 || u > 1) continue;
		const qx = sy * e1z - sz * e1y, qy = sz * e1x - sx * e1z, qz = sx * e1y - sy * e1x;
		const v = (dx * qx + dy * qy + dz * qz) * inv;
		if (v < 0 || u + v > 1) continue;
		const t = (e2x * qx + e2y * qy + e2z * qz) * inv;
		if (t > 0 && t < best) best = t;
	}
	return best;
}

/**
 * Wall thickness where it matters: from points spread over each part's surface by area, a ray goes inward
 * and meets the other side of the wall. The faces it found thin are marked.
 */
function walls(parts: PrintPart[], marks: Uint8Array[]): { thinnest: number | null; warnings: string[] } {
	const total = parts.reduce((n, p) => n + p.triangles.length / 9, 0);
	const samples = Math.max(16, Math.min(256, Math.floor(WALL_BUDGET / Math.max(total, 1))));
	const thinParts: { name: string; share: number; least: number; where: V3 }[] = [];
	let thinnest: number | null = null;
	parts.forEach(({ name, triangles: tris }, p) => {
		const count = tris.length / 9;
		if (!count) return;
		const areas = new Float64Array(count);
		let sum = 0;
		for (let t = 0; t < count; t++) areas[t] = sum += triangleArea(tris, t);
		let [thin, probed, least] = [0, 0, Infinity];
		let where: V3 = [0, 0, 0];
		for (let s = 0; s < samples; s++) {
			// evenly by area: the sample lands on the face that holds this share of it
			const target = ((s + 0.5) / samples) * sum;
			let [lo, hi] = [0, count - 1];
			while (lo < hi) {
				const mid = (lo + hi) >> 1;
				if (areas[mid] < target) lo = mid + 1;
				else hi = mid;
			}
			const o = lo * 9;
			const c = [0, 1, 2].map((k) => (tris[o + k] + tris[o + 3 + k] + tris[o + 6 + k]) / 3) as V3;
			const u = [0, 1, 2].map((k) => tris[o + 3 + k] - tris[o + k]);
			const v = [0, 1, 2].map((k) => tris[o + 6 + k] - tris[o + k]);
			const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
			const len = Math.hypot(n[0], n[1], n[2]);
			if (len === 0) continue;
			const inward = n.map((x) => -x / len) as V3;
			const distance = rayDistance(tris, c.map((x, k) => x + inward[k] * 1e-3) as V3, inward);
			if (distance === Infinity) continue;
			probed++;
			if (distance >= MIN_WALL_MM) continue;
			thin++;
			marks[p][lo] = MARK.thin;
			if (distance < least) [least, where] = [distance, c];
		}
		if (!thin) return;
		thinnest = Math.min(thinnest ?? Infinity, least);
		if (thin / probed < THIN_SHARE || thinParts.some((t) => t.name === name)) return;
		thinParts.push({ name, share: thin / probed, least, where });
	});
	if (!thinParts.length) return { thinnest, warnings: [] };
	// one note for them all: a model full of fine detail would otherwise bury the notes that matter
	const worst = thinParts.reduce((a, b) => (b.least < a.least ? b : a));
	const named = thinParts.slice(0, 6).map((t) => `«${t.name}» (${Math.round(t.share * 100)} %)`).join(', ') + (thinParts.length > 6 ? ` and ${thinParts.length - 6} more` : '');
	return {
		thinnest,
		warnings: [`For printing: walls thinner than ${mm(MIN_WALL_MM)} mm in ${named} of their surface; thinnest ≈ ${mm(worst.least)} mm in «${worst.name}» near X ${mm(worst.where[0])}, Y ${mm(worst.where[1])}, Z ${mm(worst.where[2])}. A 0.4 mm nozzle prints them poorly or not at all: thicken them, unless they are meant as fine detail.`]
	};
}
