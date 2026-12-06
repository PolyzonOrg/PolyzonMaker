/**
 * What a part is made of, as facts to build on instead of guessed coordinates: its flat faces, the round
 * holes and the pegs (pins, shafts, bosses) with their axes and diameters, and the planes it is mirror-
 * symmetric about. forma compiles such facts when a mesh comes in; here they are read from the triangles,
 * so a finished model from the library (a mesh with no program behind it) can be fitted, docked and changed
 * as surely as a built one.
 */
import { weld } from '../studio/tools/weld';
import { rayDistance } from './printing';

type V3 = [number, number, number];
export type SideName = 'top' | 'bottom' | 'front' | 'back' | 'left' | 'right';

export interface Flat {
	/** Outward, unit. */
	n: V3;
	/** The middle of the face. */
	at: V3;
	/** Its extent across the face, mm. */
	size: [number, number];
	area: number;
	/** When it faces along an axis. */
	side?: SideName;
}

export interface Round {
	kind: 'hole' | 'peg';
	d: number;
	/** Unit, along the axis; for an axis of the world, pointing its way. */
	axis: V3;
	/** The middle of it, on the axis. */
	at: V3;
	length: number;
	/** Where the axis leaves it at each end: at − axis·length/2, at + axis·length/2. */
	ends: [V3, V3];
	/** A hole open at that end (a blind one has a floor at the other). */
	open: [boolean, boolean];
}

export interface Facts {
	flats: Flat[];
	holes: Round[];
	pegs: Round[];
	/** Planes it is mirror-symmetric about, as `x=0`. */
	mirrors: string[];
}

const SIDE_OF: Record<string, SideName> = { '0,0,1': 'top', '0,0,-1': 'bottom', '0,-1,0': 'front', '0,1,0': 'back', '-1,0,0': 'left', '1,0,0': 'right' };
const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = (a: V3): V3 => {
	const l = Math.hypot(...a) || 1;
	return [a[0] / l, a[1] / l, a[2] / l];
};
/** A direction within half a degree of an axis is that axis. */
const snapped = (a: V3): V3 => (a.some((k) => Math.abs(k) > 0.99996) ? (a.map((k) => (Math.abs(k) > 0.99996 ? Math.sign(k) : 0)) as V3) : a);
/** Two directions across a plane of normal n. */
export function basis(n: V3): [V3, V3] {
	const side = SIDE_OF[n.join(',')];
	if (side) {
		const flat: Record<SideName, [V3, V3]> = { top: [[1, 0, 0], [0, 1, 0]], bottom: [[1, 0, 0], [0, -1, 0]], front: [[1, 0, 0], [0, 0, 1]], back: [[-1, 0, 0], [0, 0, 1]], left: [[0, -1, 0], [0, 0, 1]], right: [[0, 1, 0], [0, 0, 1]] };
		return flat[side];
	}
	const u = unit(cross(Math.abs(n[2]) < 0.9 ? [0, 0, 1] : [1, 0, 0], n));
	return [u, cross(n, u)];
}

/** For each triangle, the one across each of its edges; -1 at an open edge. */
function neighboursOf(indices: ArrayLike<number>, vertices: number, count: number): Int32Array {
	const out = new Int32Array(count * 3).fill(-1);
	const edges = new Map<number, number>();
	for (let t = 0; t < count; t++)
		for (let k = 0; k < 3; k++) {
			const [a, b] = [indices[t * 3 + k], indices[t * 3 + ((k + 1) % 3)]];
			const key = Math.min(a, b) * vertices + Math.max(a, b);
			const other = edges.get(key);
			if (other === undefined) edges.set(key, t * 3 + k);
			else {
				out[t * 3 + k] = Math.floor(other / 3);
				out[other] = t;
			}
		}
	return out;
}

/**
 * The triangles `keep` takes, joined across their edges where `joins` says so, as groups.
 * ponytail: about a second for 100 000 triangles on a slow PC; a grid of buckets if generated models get bigger.
 */
function groups(neighbours: Int32Array, keep: (t: number) => boolean, joins: (a: number, b: number) => boolean): number[][] {
	const count = neighbours.length / 3;
	const parent = Int32Array.from({ length: count }, (_, i) => i);
	const find = (i: number): number => {
		while (parent[i] !== i) i = parent[i] = parent[parent[i]];
		return i;
	};
	const kept = new Uint8Array(count);
	for (let t = 0; t < count; t++) kept[t] = keep(t) ? 1 : 0;
	for (let t = 0; t < count; t++) {
		if (!kept[t]) continue;
		for (let k = 0; k < 3; k++) {
			const o = neighbours[t * 3 + k];
			if (o > t && kept[o] && joins(t, o)) parent[find(o)] = find(t);
		}
	}
	const out = new Map<number, number[]>();
	for (let t = 0; t < count; t++) {
		if (!kept[t]) continue;
		const root = find(t);
		const list = out.get(root);
		if (list) list.push(t);
		else out.set(root, [t]);
	}
	return [...out.values()];
}

export function facts(tris: Float32Array, most = 8): Facts {
	const count = tris.length / 9;
	if (!count) return { flats: [], holes: [], pegs: [], mirrors: [] };
	const normals = new Float64Array(count * 3);
	const areas = new Float64Array(count);
	let total = 0;
	const lo: V3 = [Infinity, Infinity, Infinity];
	const hi: V3 = [-Infinity, -Infinity, -Infinity];
	for (let t = 0; t < count; t++) {
		const o = t * 9;
		const u: V3 = [tris[o + 3] - tris[o], tris[o + 4] - tris[o + 1], tris[o + 5] - tris[o + 2]];
		const v: V3 = [tris[o + 6] - tris[o], tris[o + 7] - tris[o + 1], tris[o + 8] - tris[o + 2]];
		const n = cross(u, v);
		const len = Math.hypot(...n);
		areas[t] = len / 2;
		total += len / 2;
		if (len > 0) normals.set([n[0] / len, n[1] / len, n[2] / len], t * 3);
		for (let c = 0; c < 9; c++) [lo[c % 3], hi[c % 3]] = [Math.min(lo[c % 3], tris[o + c]), Math.max(hi[c % 3], tris[o + c])];
	}
	const span = Math.max(hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]);
	const { indices, positions } = weld(tris, Math.max(1e-4, span * 1e-6));
	const normal = (t: number): V3 => [normals[t * 3], normals[t * 3 + 1], normals[t * 3 + 2]];
	const corner = (t: number, k: number): V3 => {
		const i = indices[t * 3 + k] * 3;
		return [positions[i], positions[i + 1], positions[i + 2]];
	};
	const flatTol = Math.max(0.01, span * 1e-4);
	const vertices = positions.length / 3;
	const neighbours = neighboursOf(indices, vertices, count);
	const flats = groups(neighbours, (t) => areas[t] > 0, (a, b) => dot(normal(a), normal(b)) > 0.9998 && Math.abs(dot(normal(a), corner(b, 0)) - dot(normal(a), corner(a, 0))) < flatTol)
		.map((list) => flatOf(list))
		.filter((f) => f.area >= Math.max(1, total * 0.005))
		.sort((a, b) => b.area - a.area);

	function flatOf(list: number[]): Flat {
		const n: V3 = [0, 0, 0];
		const at: V3 = [0, 0, 0];
		let area = 0;
		for (const t of list) {
			area += areas[t];
			for (let k = 0; k < 3; k++) {
				n[k] += normals[t * 3 + k] * areas[t];
				at[k] += ((tris[t * 9 + k] + tris[t * 9 + 3 + k] + tris[t * 9 + 6 + k]) / 3) * areas[t];
			}
		}
		const facing = snapped(unit(n));
		const [u, v] = basis(facing);
		const range = [Infinity, -Infinity, Infinity, -Infinity];
		for (const t of list)
			for (let k = 0; k < 3; k++) {
				const p = corner(t, k);
				[range[0], range[1]] = [Math.min(range[0], dot(p, u)), Math.max(range[1], dot(p, u))];
				[range[2], range[3]] = [Math.min(range[2], dot(p, v)), Math.max(range[3], dot(p, v))];
			}
		const side = SIDE_OF[facing.join(',')];
		// the middle of its outline, on the face: holes in it do not pull it aside
		const level = dot(facing, at) / (area || 1);
		const middle = [0, 1, 2].map((k) => facing[k] * level + (u[k] * (range[0] + range[1])) / 2 + (v[k] * (range[2] + range[3])) / 2) as V3;
		return { n: facing, at: middle, size: [range[1] - range[0], range[3] - range[2]], area, ...(side ? { side } : {}) };
	}

	// rounds: walls standing along an axis that lie on a circle about it; the world's axes and the faces' normals
	const axes: V3[] = [];
	for (const a of [[1, 0, 0], [0, 1, 0], [0, 0, 1], ...flats.slice(0, 6).map((f) => f.n)] as V3[]) if (!axes.some((b) => Math.abs(dot(a, b)) > 0.999)) axes.push(a);
	const rounds: Round[] = [];
	for (const axis of axes) {
		const [u, v] = basis(axis);
		const walls = groups(neighbours, (t) => areas[t] > 0 && Math.abs(dot(normal(t), axis)) < 0.08, () => true);
		for (const list of walls) {
			if (list.length < 6) continue;
			const round = roundOf(list, axis, u, v);
			if (round && !rounds.some((r) => r.kind === round.kind && Math.abs(r.d - round.d) < 0.01 * round.d && Math.hypot(...cross(r.axis, round.axis)) < 0.01 && Math.hypot(...cross(r.axis, minus(round.at, r.at))) < 0.02 * round.d)) rounds.push(round);
		}
	}

	function roundOf(list: number[], axis: V3, u: V3, v: V3): Round | null {
		const seen = new Set<number>();
		const flat: [number, number][] = [];
		let [low, high] = [Infinity, -Infinity];
		for (const t of list)
			for (let k = 0; k < 3; k++) {
				const i = indices[t * 3 + k];
				if (seen.has(i)) continue;
				seen.add(i);
				const p = corner(t, k);
				flat.push([dot(p, u), dot(p, v)]);
				[low, high] = [Math.min(low, dot(p, axis)), Math.max(high, dot(p, axis))];
			}
		const circle = fitCircle(flat);
		if (!circle || high - low < 1e-3) return null;
		const [cu, cv, r] = circle;
		if (r < 0.2 || r > span) return null;
		// the walls go round: no gap wider than a third of the way round
		const angles = flat.map(([a, b]) => Math.atan2(b - cv, a - cu)).sort((a, b) => a - b);
		const gap = Math.max(...angles.map((a, i) => (i ? a - angles[i - 1] : a + 2 * Math.PI - angles[angles.length - 1])));
		if (gap > (2 * Math.PI) / 3) return null;
		let outward = 0;
		let off = 0;
		for (const t of list) {
			const c = [0, 1, 2].map((k) => (tris[t * 9 + k] + tris[t * 9 + 3 + k] + tris[t * 9 + 6 + k]) / 3) as V3;
			const radial = [dot(c, u) - cu, dot(c, v) - cv];
			outward += (dot(normal(t), u) * radial[0] + dot(normal(t), v) * radial[1]) * areas[t];
			// the faces lie on the circle too, not only their corners: a box's four sides have corners on one
			off = Math.max(off, Math.abs(Math.hypot(radial[0], radial[1]) - r) / r);
		}
		if (off > 0.1) return null;
		const centre = (along: number) => [0, 1, 2].map((k) => u[k] * cu + v[k] * cv + axis[k] * along) as V3;
		const ends: [V3, V3] = [centre(low), centre(high)];
		const kind = outward < 0 ? 'hole' : 'peg';
		// a hole is open at an end when a ray from its middle goes out there without meeting a floor
		const middle = centre((low + high) / 2);
		const reach = (high - low) / 2 + Math.max(0.05, r * 0.05);
		const open: [boolean, boolean] = kind === 'hole' ? [rayDistance(tris, middle, axis.map((k) => -k) as V3) > reach, rayDistance(tris, middle, axis) > reach] : [true, true];
		return { kind, d: 2 * r, axis, at: middle, length: high - low, ends, open };
	}

	return {
		flats: flats.slice(0, most),
		holes: rounds.filter((r) => r.kind === 'hole').sort((a, b) => b.d - a.d).slice(0, most),
		pegs: rounds.filter((r) => r.kind === 'peg').sort((a, b) => b.d - a.d).slice(0, most),
		mirrors: mirrors(tris, lo, hi)
	};
}

const minus = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];

/** The circle closest to points (least squares on x² + y² + Dx + Ey + F = 0), when they lie on one; [cx, cy, r]. */
export function fitCircle(points: [number, number][]): [number, number, number] | null {
	if (points.length < 5) return null;
	// shifted to their middle, so far-off coordinates keep their digits
	const [mx, my] = [points.reduce((s, p) => s + p[0], 0) / points.length, points.reduce((s, p) => s + p[1], 0) / points.length];
	const m = [
		[0, 0, 0],
		[0, 0, 0],
		[0, 0, 0]
	];
	const rhs = [0, 0, 0];
	for (const [px, py] of points) {
		const [x, y] = [px - mx, py - my];
		const row = [x, y, 1];
		const b = -(x * x + y * y);
		for (let i = 0; i < 3; i++) {
			rhs[i] += row[i] * b;
			for (let j = 0; j < 3; j++) m[i][j] += row[i] * row[j];
		}
	}
	const s = solve3(m, rhs);
	if (!s) return null;
	const [cx, cy] = [-s[0] / 2, -s[1] / 2];
	const r2 = cx * cx + cy * cy - s[2];
	if (!(r2 > 0)) return null;
	const r = Math.sqrt(r2);
	const misses = points.map(([px, py]) => Math.abs(Math.hypot(px - mx - cx, py - my - cy) - r));
	const rms = Math.sqrt(misses.reduce((sum, e) => sum + e * e, 0) / misses.length);
	if (rms > 0.02 * r || Math.max(...misses) > 0.06 * r) return null;
	return [cx + mx, cy + my, r];
}

function solve3(m: number[][], b: number[]): number[] | null {
	const det = (a: number[][]) => a[0][0] * (a[1][1] * a[2][2] - a[1][2] * a[2][1]) - a[0][1] * (a[1][0] * a[2][2] - a[1][2] * a[2][0]) + a[0][2] * (a[1][0] * a[2][1] - a[1][1] * a[2][0]);
	const d = det(m);
	if (Math.abs(d) < 1e-12) return null;
	return [0, 1, 2].map((c) => det(m.map((row, i) => row.map((v, j) => (j === c ? b[i] : v)))) / d);
}

/** The planes through the middle it looks the same across: cells of a grid over its box, compared with their mirror. */
function mirrors(tris: Float32Array, lo: V3, hi: V3): string[] {
	const N = 24;
	const cell = (p: number, k: number) => Math.min(N - 1, Math.max(0, Math.floor(((p - lo[k]) / (hi[k] - lo[k] || 1)) * N)));
	const full = new Set<number>();
	for (let o = 0; o < tris.length; o += 3) full.add((cell(tris[o], 0) * N + cell(tris[o + 1], 1)) * N + cell(tris[o + 2], 2));
	const out: string[] = [];
	(['x', 'y', 'z'] as const).forEach((name, k) => {
		if (hi[k] - lo[k] < 1e-6) return;
		let same = 0;
		for (const key of full) {
			const at = [Math.floor(key / N / N), Math.floor(key / N) % N, key % N];
			at[k] = N - 1 - at[k];
			if (full.has((at[0] * N + at[1]) * N + at[2])) same++;
		}
		if (same / full.size >= 0.95) out.push(`${name}=${Math.round(((lo[k] + hi[k]) / 2) * 100) / 100}`);
	});
	return out;
}

const mm = (v: number) => String(Math.round(v * 100) / 100);
const point = (p: V3) => p.map(mm).join(',');
const direction = (a: V3) => (a.filter((k) => k !== 0).length === 1 ? `${a.find((k) => k !== 0)! < 0 ? '-' : ''}${'xyz'[a.findIndex((k) => k !== 0)]}` : `(${a.map((k) => mm(k)).join(',')})`);

/** The facts in a few lines for an agent. */
export function factLines(f: Facts): string[] {
	const round = (r: Round) => `Ø${mm(r.d)} along ${direction(r.axis)} ${r.kind === 'hole' ? (r.open.every(Boolean) ? 'through ' : 'blind ') : ''}${mm(r.length)} @${point(r.at)}`;
	return [
		...(f.flats.length ? [`flats: ${f.flats.map((s) => `${s.side ?? direction(s.n)} ${mm(s.size[0])}×${mm(s.size[1])} @${point(s.at)}`).join('; ')}`] : []),
		...(f.holes.length ? [`holes: ${f.holes.map(round).join('; ')}`] : []),
		...(f.pegs.length ? [`pegs: ${f.pegs.map(round).join('; ')}`] : []),
		...(f.mirrors.length ? [`mirror ${f.mirrors.join(', ')}`] : [])
	];
}
