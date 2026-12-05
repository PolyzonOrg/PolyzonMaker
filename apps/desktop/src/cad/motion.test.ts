// Parts that turn or slide, taken through their travel on real Manifold solids.
import { beforeAll, describe, expect, it } from 'vitest';
import Manifold from 'manifold-3d';
import type { Manifold as Solid, ManifoldToplevel } from 'manifold-3d';
import { fromManifold } from '../studio/tools/solid';
import { poseMatrix, rotation, travelLine, travels, travelWarnings, type Motion, type MovingBody } from './motion';

let mf: ManifoldToplevel;

beforeAll(async () => {
	mf = await Manifold();
	mf.setup();
}, 60_000);

type V3 = [number, number, number];
function body(name: string, solid: Solid, motion?: Motion): MovingBody {
	const { min, max } = solid.boundingBox();
	return { name, min: min as V3, max: max as V3, triangles: fromManifold(solid), motion };
}
const block = (size: V3, at: V3) => mf.Manifold.cube(size).translate(at);
/** A box 60×40×30 and its lid 4 mm thick on top, hinged along X at the back top edge. */
const box = () => body('box', block([60, 40, 30], [-30, -20, 0]));
const lid = (from: number, to: number) => body('lid', block([60, 40, 4], [-30, -20, 30]), { kind: 'turn', axis: [1, 0, 0], pivot: [0, 20, 30], from, to });

describe('a pose', () => {
	it('turns about an axis through a pivot, and slides', () => {
		const m = poseMatrix({ kind: 'turn', axis: [0, 0, 1], pivot: [10, 0, 0], from: 0, to: 90 }, 90);
		const p = [20, 0, 0];
		const out = [0, 1, 2].map((r) => m[r] * p[0] + m[4 + r] * p[1] + m[8 + r] * p[2] + m[12 + r]);
		out.forEach((v, i) => expect(v).toBeCloseTo([10, 10, 0][i], 6));
		expect(poseMatrix({ kind: 'slide', by: [0, -80, 0] }, 30).slice(12, 15)).toEqual([0, -30, 0]);
		rotation([1, 0, 0], 90)([0, 1, 0]).forEach((v, i) => expect(v).toBeCloseTo([0, 0, 1][i], 6));
	});
});

describe('travels', () => {
	it('finds where a lid turned the wrong way runs into its box, and lets the right way pass', () => {
		const [down] = travels(mf, [box(), lid(0, 110)]);
		expect(down.hit).toMatchObject({ other: 'box' });
		expect(down.hit!.at).toBeGreaterThan(0);
		expect(down.hit!.at).toBeLessThanOrEqual(10);
		const [up] = travels(mf, [box(), lid(-110, 0)]);
		expect(up.hit).toBeNull();
	});

	it('does not count a pin the part turns about', () => {
		const pin = body('pin', mf.Manifold.cylinder(80, 2, 2, 32, true).rotate([0, 90, 0]).translate([0, 20, 30]));
		const [up] = travels(mf, [box(), pin, lid(-110, 0)]);
		expect(up.hit).toBeNull();
	});

	it('finds how far a drawer slides before it hits, and the closest pass of a clear one', () => {
		const wall = body('wall', block([10, 40, 40], [0, -20, 0]));
		const drawer = (by: V3) => body('drawer', block([20, 20, 20], [-25, -10, 5]), { kind: 'slide', by });
		const [into] = travels(mf, [wall, drawer([20, 0, 0])]);
		expect(into.hit?.other).toBe('wall');
		expect(into.hit!.at).toBeGreaterThan(5);
		expect(into.hit!.at).toBeLessThan(8);
		const [along] = travels(mf, [wall, drawer([0, 30, 0])]);
		expect(along.hit).toBeNull();
		expect(along.closest).toBeNull();
	});

	it('says it in a line and warns of a hit', () => {
		const list = travels(mf, [box(), lid(0, 110)]);
		expect(travelLine(list)).toMatch(/^motion lid turns 0\.\.110° about x: hits box at \d+°/);
		expect(travelWarnings(list)[0]).toMatch(/^«lid» turning 0\.\.110° hits «box» at \d+°/);
		expect(travelLine(travels(mf, [box(), lid(-110, 0)]))).toBe('motion lid turns -110..0° about x: clear');
	});
});
