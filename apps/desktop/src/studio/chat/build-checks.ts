/**
 * What the CAD worker measures on every build and tells the assistant as
 * warnings: a doubt about the picture becomes a number. A part in pieces and
 * parts that hang in the air; how the model prints is cad/printing.ts.
 */
import type { Triangles } from '$lib/tools/stl';
import { weld } from '$lib/tools/weld';

const mm = (v: number) => String(Math.round(v * 10) / 10).replace('.', ',');

/**
 * Bodies of a mesh that do not touch: shells joined through shared corners;
 * with `touching`, also shells whose boxes meet — parts set against each
 * other count as one.
 * ponytail: box contact, so a ring floating round a post counts as touching;
 * the CAD worker measures real distances between solid parts.
 */
export function separateBodies(tris: Triangles, touching = true): number {
	const { indices, positions } = weld(tris, 1e-3);
	const parent = Int32Array.from({ length: positions.length / 3 }, (_, i) => i);
	const find = (i: number): number => {
		while (parent[i] !== i) i = parent[i] = parent[parent[i]];
		return i;
	};
	for (let t = 0; t < indices.length; t += 3) {
		const a = find(indices[t]);
		parent[find(indices[t + 1])] = a;
		parent[find(indices[t + 2])] = a;
	}
	const boxes = new Map<number, number[]>();
	for (let t = 0; t < indices.length; t++) {
		const v = indices[t];
		const root = find(v);
		const b = boxes.get(root) ?? [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity];
		for (let k = 0; k < 3; k++) {
			b[k] = Math.min(b[k], positions[v * 3 + k]);
			b[k + 3] = Math.max(b[k + 3], positions[v * 3 + k]);
		}
		boxes.set(root, b);
	}
	const roots = [...boxes.keys()];
	if (touching) {
		const meet = (a: number[], b: number[]) =>
			[0, 1, 2].every((k) => a[k] <= b[k + 3] + 0.2 && b[k] <= a[k + 3] + 0.2);
		for (const a of roots) {
			for (const b of roots) {
				if (a < b && meet(boxes.get(a)!, boxes.get(b)!)) parent[find(b)] = find(a);
			}
		}
	}
	return new Set(roots.map(find)).size;
}

type V3 = [number, number, number];

/** How far apart two boxes are (0 when they meet or overlap). */
function boxGap(a: { min: V3; max: V3 }, b: { min: V3; max: V3 }): number {
	const d = [0, 1, 2].map((k) => Math.max(0, a.min[k] - b.max[k], b.min[k] - a.max[k]));
	return Math.hypot(d[0], d[1], d[2]);
}

/**
 * Parts of a CAD build that hang in the air: groups of parts that touch
 * each other (exact `distance` where boxes meet) but neither another group
 * nor the bed. Distances past `budgetMs` count as touching — a missed
 * warning, never a false one.
 */
export function floatingParts(
	parts: Array<{ name: string; min: V3; max: V3 }>,
	distance: (i: number, j: number) => number,
	budgetMs = 3000
): string[] {
	if (parts.length < 2) return [];
	const parent = parts.map((_, i) => i);
	const find = (i: number): number => (parent[i] === i ? i : (parent[i] = find(parent[i])));
	const until = Date.now() + budgetMs;
	for (let i = 0; i < parts.length; i++) {
		for (let j = i + 1; j < parts.length; j++) {
			if (find(i) === find(j) || boxGap(parts[i], parts[j]) > 0.1) continue;
			if (Date.now() > until || distance(i, j) <= 0.05) parent[find(j)] = find(i);
		}
	}
	const bed = Math.min(...parts.map((p) => p.min[2]));
	const groups = new Map<number, number[]>();
	parts.forEach((_, i) => groups.set(find(i), [...(groups.get(find(i)) ?? []), i]));
	const out: string[] = [];
	for (const members of groups.values()) {
		if (members.some((i) => parts[i].min[2] <= bed + 0.05)) continue;
		let nearest = -1;
		let gap = Infinity;
		for (const i of members) {
			parts.forEach((p, j) => {
				if (members.includes(j)) return;
				const g = boxGap(parts[i], p);
				if (g < gap) [gap, nearest] = [g, j];
			});
		}
		const names = members.map((i) => `«${parts[i].name}»`).join(', ');
		out.push(
			`${names} ${members.length > 1 ? 'hang' : 'hangs'} in the air: touching neither the bed nor the other parts` +
				(nearest >= 0
					? ` (nearest: «${parts[nearest].name}»${gap > 0 ? `, gap ≈ ${mm(gap)} mm` : ''})`
					: '') +
				'. Move it into contact or join it with a connecting piece.'
		);
	}
	return out;
}
