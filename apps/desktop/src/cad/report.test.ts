// What a model reads after a build: all of it at first, then what changed, and one part when asked.
import { describe, expect, it } from 'vitest';
import type { BuiltPart } from './client';
import { partLines, partReport, report, type BuildState } from './report';

const part = (name: string, x: number, size = 10): BuiltPart => ({ name, min: [x, 0, 0], max: [x + size, size, size], volume: size ** 3, kind: 'solid', triangles: new Float32Array(), marks: new Uint8Array() });
const state = (parts: BuiltPart[], more: Partial<BuildState> = {}): BuildState => ({ compiling: false, error: null, parts, params: [], warnings: [], contacts: [], travels: [], print: null, elapsed: 1200, ...more });
const first = [part('base', 0), part('leg', 20), part('leg', 40), part('lid', 60), part('knob', 80)];

describe('the report', () => {
	it('lists every part at first, copies under one name in one line', () => {
		const text = report(state(first));
		expect(text.split('\n')).toEqual(['built 1.2s 90×10×10 mm', 'base 10×10×10 @5,5,5', 'leg ×2 30×10×10 @35,5,5', 'lid 10×10×10 @65,5,5', 'knob 10×10×10 @85,5,5']);
	});

	it('after a change says what changed, what went and how many are as before', () => {
		const before = partLines(first);
		const next = [part('base', 0, 12), part('leg', 20), part('leg', 40), part('lid', 60), part('handle', 80)];
		expect(report(state(next), before).split('\n')).toEqual(['built 1.2s 90×12×12 mm', 'base 12×12×12 @6,6,6', 'handle 10×10×10 @85,5,5', 'gone knob', '2 parts as before']);
	});

	it('lists a model of two parts whole every time', () => {
		const two = [part('a', 0), part('b', 20)];
		expect(report(state(two), partLines(two)).split('\n')).toHaveLength(3);
	});

	it('tells one part in detail, and names the parts there are when asked for another', () => {
		const s = state(first, { contacts: [{ a: 'base', b: 'lid', kind: 'gap', amount: 0.2 }, { a: 'leg', b: 'knob', kind: 'touch', amount: 0 }], warnings: ['«base» and «lid» are 0.2 mm apart', '«leg» is 2 pieces'] });
		expect(partReport(s, 'base').split('\n')).toEqual(['base 10×10×10 @5,5,5', 'volume 1000 mm³, exact solid', 'contacts base–lid gap 0.2 mm', '! «base» and «lid» are 0.2 mm apart']);
		expect(() => partReport(s, 'door')).toThrow('No part «door». There are: base, leg, lid, knob');
	});

	it('says how it prints in one line', () => {
		const print = { bed: 412.4, support: 0.18, thinnest: 0.55, better: { side: '+z', turn: "turn(180, 'x')", less: 0.9 } };
		expect(report(state(first.slice(0, 1), { print })).split('\n')[2]).toBe("print: on the bed 412 mm², needs supports under 18 % of the surface, 90 % less with +z down: turn(180, 'x'), thinnest wall 0.6 mm");
		expect(report(state(first.slice(0, 1), { print: { bed: 100, support: 0, thinnest: null, better: null } })).split('\n')[2]).toBe('print: on the bed 100 mm², no supports');
	});

	it('says when there is nothing to tell yet', () => {
		expect(report(state([], { compiling: true }))).toMatch(/^building/);
		expect(report(state(first, { error: 'line 3: oops' }))).toBe('error: line 3: oops');
	});
});
