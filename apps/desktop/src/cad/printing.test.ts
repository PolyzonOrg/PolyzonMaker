// How a model prints standing as built, measured on real Manifold solids.
import { beforeAll, describe, expect, it } from 'vitest';
import Manifold from 'manifold-3d';
import type { ManifoldToplevel, Manifold as Solid } from 'manifold-3d';
import { fromManifold } from '../studio/tools/solid';
import { MARK, printing } from './printing';

let mf: ManifoldToplevel;

beforeAll(async () => {
	mf = await Manifold();
	mf.setup();
}, 60_000);

const box = (size: [number, number, number], at: [number, number, number] = [0, 0, 0]) => mf.Manifold.cube(size).translate(at);
const check = (...solids: Solid[]) => printing(solids.map((s, i) => ({ name: `part${i}`, triangles: fromManifold(s) })));
const marked = (marks: Uint8Array[], mark: number) => marks.some((m) => m.includes(mark));

describe('printing', () => {
	it('finds nothing wrong with a cube, and puts its bottom on the bed', () => {
		const { warnings, summary, marks } = check(box([20, 20, 20]));
		expect(warnings).toEqual([]);
		expect(summary.bed).toBeCloseTo(400, 0);
		expect(summary.support).toBe(0);
		expect(marked(marks, MARK.bed)).toBe(true);
		expect(marked(marks, MARK.support)).toBe(false);
	});

	it('wants supports under a wide cap, and says that upside down it needs none', () => {
		const { warnings, summary, marks } = check(box([10, 10, 20], [25, 25, 0]).add(box([60, 60, 4], [0, 0, 20])));
		expect(summary.support).toBeCloseTo(3500 / 8960, 2);
		expect(marked(marks, MARK.support)).toBe(true);
		expect(summary.better).toEqual({ side: '+z', turn: "turn(180, 'x')", less: 1 });
		expect(warnings).toEqual([`For printing: about 39 % of the surface overhangs more than 45° over air (Z 20–20 mm) and needs supports. With its +z side down it needs about 100 % less: turn(180, 'x').`]);
	});

	it('bridges a short gap between two pillars without supports', () => {
		const { warnings, marks } = check(box([5, 10, 10]).add(box([5, 10, 10], [9, 0, 0])).add(box([14, 10, 3], [0, 0, 10])));
		expect(marked(marks, MARK.bridge)).toBe(true);
		expect(marked(marks, MARK.support)).toBe(false);
		expect(warnings).toEqual([]);
	});

	it('sees a model that would tip over', () => {
		const { warnings } = check(box([6, 6, 30]).add(box([40, 6, 6], [0, 0, 24])));
		expect(warnings.some((w) => w.includes('it would tip over'))).toBe(true);
	});

	it('sees a ball standing on a point, its lower half over air', () => {
		const ball = mf.Manifold.sphere(10, 64);
		const { warnings, summary } = check(ball.translate([0, 0, -ball.boundingBox().min[2]]));
		expect(warnings).toHaveLength(2);
		// below 45° of a ball is 1 − cos 45° of half its surface
		expect(summary.support).toBeCloseTo((1 - Math.SQRT1_2) / 2, 1);
		expect(summary.better).toBeNull();
		expect(warnings[1]).toMatch(/^For printing: it touches the bed with only [\d.]+ mm², a point or an edge/);
	});

	it('finds a fin too thin for the nozzle and marks it', () => {
		const { warnings, summary, marks } = check(box([30, 30, 3]).add(box([30, 0.5, 15], [0, 15, 3])));
		expect(summary.thinnest).toBeCloseTo(0.5, 2);
		expect(marked(marks, MARK.thin)).toBe(true);
		expect(warnings.some((w) => /^For printing: walls thinner than 0.8 mm in «part0» \(\d+ %\) of their surface; thinnest ≈ 0.5 mm in «part0»/.test(w))).toBe(true);
	});

	it('says thin walls of many parts in one note', () => {
		const fin = (x: number) => box([0.5, 20, 10], [x, 0, 0]);
		const { warnings } = check(box([60, 30, 3], [-5, -5, -3]), ...[0, 6, 12, 18, 24, 30, 36].map(fin));
		const thin = warnings.filter((w) => w.includes('walls thinner'));
		expect(thin).toHaveLength(1);
		expect(thin[0]).toMatch(/«part1» \(\d+ %\), «part2».*«part6» \(\d+ %\) and 1 more of their surface/);
	});

	it('sees a tall post on a small foot', () => {
		const { warnings } = check(box([4, 4, 40]));
		expect(warnings).toEqual(['For printing: 40 mm tall on a foot 4 mm wide, it may wobble or come off the bed. A brim or a wider foot holds it.']);
	});
});
