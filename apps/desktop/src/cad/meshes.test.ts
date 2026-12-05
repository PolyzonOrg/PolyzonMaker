// Copies take their source's mesh, put where they stand: the same triangles OpenCascade would make, once.
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import * as replicad from 'replicad';
import opencascade from 'replicad-opencascadejs';
import Manifold from 'manifold-3d';
import type { ManifoldToplevel } from 'manifold-3d';
import { runCadProgram } from '../studio/cad/program';
import { withLanguage, type Param } from './lang';
import { mesher } from './meshes';

let mf: ManifoldToplevel;

beforeAll(async () => {
	replicad.setOC(await opencascade());
	mf = await Manifold();
	mf.setup();
	replicad.setManifold(mf);
}, 60_000);

afterEach(() => vi.restoreAllMocks());

const build = (code: string) => runCadProgram(replicad, code, withLanguage({ params: [] as Param[] }, { warnings: [], manifold: mf }, replicad));
const quality = { tolerance: 0.05, angularTolerance: 0.3 };
/** The triangles OpenCascade makes for this shape itself, in a fresh mesher. */
const own = (shape: unknown) => mesher(quality)({ name: 'x', shape: shape as never }).triangles;
/** How far the furthest point of `a` stands from every point of `b`: OpenCascade may order a copy's triangles its own way. */
function furthest(a: Float32Array, b: Float32Array) {
	const cell = (x: number) => Math.round(x * 100);
	const near = new Map<string, number[]>();
	for (let i = 0; i < b.length; i += 3) {
		const at = `${cell(b[i])},${cell(b[i + 1])},${cell(b[i + 2])}`;
		near.set(at, [...(near.get(at) ?? []), i]);
	}
	let worst = 0;
	for (let i = 0; i < a.length; i += 3) {
		let best = Infinity;
		for (const dx of [-1, 0, 1])
			for (const dy of [-1, 0, 1])
				for (const dz of [-1, 0, 1])
					for (const k of near.get(`${cell(a[i]) + dx},${cell(a[i + 1]) + dy},${cell(a[i + 2]) + dz}`) ?? []) best = Math.min(best, Math.hypot(a[i] - b[k], a[i + 1] - b[k + 1], a[i + 2] - b[k + 2]));
		worst = Math.max(worst, best);
	}
	return worst;
}

describe('a mesher', () => {
	it('meshes a grid of rounded keys once, and each copy lands where it stands', async () => {
		const parts = await build('return box(16, 16, 1.4, 2).grid(3, 2, 21, 21).on(box(100, 60, 10), "top")');
		expect(parts).toHaveLength(6);
		const meshing = vi.spyOn(replicad.Shape.prototype, 'mesh');
		const mesh = mesher(quality);
		const made = parts.map((p) => mesh(p));
		expect(meshing).toHaveBeenCalledTimes(1);
		vi.restoreAllMocks();
		parts.forEach((p, i) => {
			const direct = own(p.shape);
			expect(made[i].triangles.length).toBe(direct.length);
			expect(furthest(made[i].triangles, direct)).toBeLessThan(1e-3);
			expect(made[i].volume).toBeCloseTo(made[0].volume, 3);
		});
	}, 60_000);

	it('puts a turned copy right too', async () => {
		const parts = await build("return cyl(4, 20).x(30).around(5, 'z')");
		const mesh = mesher(quality);
		const made = parts.map((p) => mesh(p));
		parts.forEach((p, i) => expect(furthest(made[i].triangles, own(p.shape))).toBeLessThan(1e-3));
	}, 60_000);

	it('meshes a mirrored copy on its own: it shares nothing', async () => {
		const parts = await build("return box(10, 6, 4, 1).x(20).both('x')");
		const meshing = vi.spyOn(replicad.Shape.prototype, 'mesh');
		const mesh = mesher(quality);
		const made = parts.map((p) => mesh(p));
		expect(meshing).toHaveBeenCalledTimes(2);
		vi.restoreAllMocks();
		parts.forEach((p, i) => expect(furthest(made[i].triangles, own(p.shape))).toBeLessThan(1e-3));
	}, 60_000);
});
