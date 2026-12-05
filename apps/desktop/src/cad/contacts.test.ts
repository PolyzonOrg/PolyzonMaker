// How the parts of a build stand to each other, measured on real Manifold solids.
import { beforeAll, describe, expect, it } from 'vitest';
import Manifold from 'manifold-3d';
import type { ManifoldToplevel } from 'manifold-3d';
import { fromManifold } from '../studio/tools/solid';
import { contactLine, contacts, contactWarnings, type Body } from './contacts';

let mf: ManifoldToplevel;

beforeAll(async () => {
	mf = await Manifold();
	mf.setup();
}, 60_000);

/** A 10 mm cube with its low corner at x. */
function cube(name: string, x: number, y = 0): Body {
	return { name, min: [x, y, 0], max: [x + 10, y + 10, 10], triangles: fromManifold(mf.Manifold.cube([10, 10, 10]).translate([x, y, 0])) };
}

describe('contacts', () => {
	it('tells parts that touch, stand apart by a little, overlap or are far away', () => {
		const { contacts: found } = contacts(mf, [cube('base', 0), cube('lid', 10), cube('door', -10.2), cube('pin', 5, 5), cube('far', 0, 40)]);
		const by = (b: string) => found.find((c) => c.b === b || c.a === b);
		expect(by('lid')).toMatchObject({ kind: 'touch' });
		expect(by('door')?.kind).toBe('gap');
		expect(by('door')?.amount).toBeCloseTo(0.2, 2);
		expect(by('pin')?.kind).toBe('overlap');
		expect(by('pin')?.amount).toBeCloseTo(250, 0);
		expect(by('far')).toBeUndefined();
	});

	it('measures copies of one part against the others, never against each other', () => {
		const { contacts: found } = contacts(mf, [cube('leg', 0), cube('leg', 10), cube('top', 0, 10)]);
		expect(found).toEqual([{ a: 'leg', b: 'top', kind: 'touch', amount: 0 }]);
	});

	it('says it in a line, and warns of a gap a print would close', () => {
		const { contacts: found } = contacts(mf, [cube('base', 0), cube('lid', 10), cube('door', -10.2), cube('pin', 5, 5)]);
		expect(contactLine(found)).toBe('contacts base–lid touch, base–door gap 0.2 mm, base–pin overlap 250 mm³, lid–pin overlap 250 mm³');
		const warnings = contactWarnings(found);
		expect(warnings).toHaveLength(1);
		expect(warnings[0]).toContain('«base» and «door» are 0.2 mm apart');
	});

	it('keeps a long line short', () => {
		const many = Array.from({ length: 15 }, (_, i) => ({ a: 'base', b: `p${i}`, kind: 'touch' as const, amount: 0 }));
		expect(contactLine(many)).toMatch(/base–p11 touch, and 3 more$/);
		expect(contactLine([])).toBe('');
	});
});
