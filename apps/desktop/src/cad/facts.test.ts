// What a part is made of, read from its triangles: the faces, holes and pegs an agent fits other parts to.
import { beforeAll, describe, expect, it } from 'vitest';
import Manifold from 'manifold-3d';
import type { ManifoldToplevel } from 'manifold-3d';
import { fromManifold } from '../studio/tools/solid';
import { factLines, facts, fitCircle } from './facts';

let mf: ManifoldToplevel;

beforeAll(async () => {
	mf = await Manifold();
	mf.setup();
}, 60_000);

/** A plate 40×30×10 on the bed with a Ø6 hole through, a Ø4 hole 4 deep from the top and a Ø8 peg 6 tall on it. */
function plate() {
	const { Manifold: M } = mf;
	const body = M.cube([40, 30, 10], true).translate([0, 0, 5]);
	const through = M.cylinder(12, 3, 3, 48, true).translate([10, 5, 5]);
	const blind = M.cylinder(5, 2, 2, 48).translate([-5, -8, 6]);
	const peg = M.cylinder(6, 4, 4, 48).translate([-10, 5, 10]);
	return fromManifold(body.subtract(through).subtract(blind).add(peg));
}

describe('facts', () => {
	it('finds the faces, the holes through and blind, and the peg, where they are', () => {
		const f = facts(plate());
		expect(f.flats[0]).toMatchObject({ side: 'bottom', n: [0, 0, -1] });
		expect(f.flats[0].size).toEqual([40, 30]);
		expect(f.flats.map((s) => s.side)).toEqual(expect.arrayContaining(['top', 'left', 'right', 'front', 'back']));
		const [wide, narrow] = f.holes;
		expect(wide.d).toBeCloseTo(6, 1);
		expect(wide.axis).toEqual([0, 0, 1]);
		expect(wide.at.map((k) => Math.round(k * 10) / 10)).toEqual([10, 5, 5]);
		expect(wide.length).toBeCloseTo(10, 3);
		expect(wide.open).toEqual([true, true]);
		expect(narrow.d).toBeCloseTo(4, 1);
		expect(narrow.length).toBeCloseTo(4, 3);
		expect(narrow.open).toEqual([false, true]);
		expect(f.pegs).toHaveLength(1);
		expect(f.pegs[0].d).toBeCloseTo(8, 1);
		expect(f.pegs[0].ends[1][2]).toBeCloseTo(16, 3);
	});

	it('says them in a few lines', () => {
		const lines = factLines(facts(plate()));
		expect(lines[0]).toMatch(/^flats: bottom 40×30 @0,0,0; top /);
		expect(lines[1]).toMatch(/^holes: Ø6(\.\d+)? along z through 10 @10,5,5; Ø4(\.\d+)? along z blind 4 @-5,-8,8$/);
		expect(lines[2]).toMatch(/^pegs: Ø8(\.\d+)? along z 6 @-10,5,13$/);
	});

	it('finds a shaft lying along x, and the planes a symmetric part mirrors about', () => {
		const shaft = fromManifold(mf.Manifold.cylinder(50, 5, 5, 64, true).rotate([0, 90, 0]).translate([0, 0, 5]));
		const f = facts(shaft);
		expect(f.pegs[0].axis).toEqual([1, 0, 0]);
		expect(f.pegs[0].d).toBeCloseTo(10, 1);
		expect(f.pegs[0].length).toBeCloseTo(50, 3);
		expect(f.mirrors).toEqual(['x=0', 'y=0', 'z=5']);
	});

	it('fits a circle to points on one, and none to points on a line', () => {
		const ring = Array.from({ length: 12 }, (_, i) => [100 + 3 * Math.cos(i / 2), -40 + 3 * Math.sin(i / 2)] as [number, number]);
		expect(fitCircle(ring)?.map((k) => Math.round(k * 1000) / 1000)).toEqual([100, -40, 3]);
		expect(fitCircle(Array.from({ length: 8 }, (_, i) => [i, 2 * i] as [number, number]))).toBeNull();
	});
});
