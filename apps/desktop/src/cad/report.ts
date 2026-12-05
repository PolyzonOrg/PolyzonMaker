/**
 * The few lines a model reads after a build. After a change it reads what changed, the parts as before
 * counted in one line, as forma answers an edit with its delta: a small model's context holds a big model
 * for longer. One part in detail when it asks.
 */
import type { BuiltPart } from './client';
import { contactLine, type Contact } from './contacts';
import { factLines, facts } from './facts';
import { travelLine, type Travel } from './motion';
import { printLine, type PrintSummary } from './printing';

export interface CadParam {
	name: string;
	value: number;
	min: number;
	max: number;
	step: number;
}

export interface BuildState {
	compiling: boolean;
	error: string | null;
	parts: BuiltPart[];
	params: CadParam[];
	warnings: string[];
	contacts: Contact[];
	travels: Travel[];
	print: PrintSummary | null;
	elapsed: number;
}

const mm = (v: number) => String(Math.round(v * 10) / 10);

function byName(parts: BuiltPart[]) {
	const named = new Map<string, BuiltPart[]>();
	for (const p of parts) named.set(p.name, [...(named.get(p.name) ?? []), p]);
	return named;
}

/** Parts under one name are one line: copies, size and where its middle is. */
export function partLines(parts: BuiltPart[]): Map<string, string> {
	return new Map(
		[...byName(parts)].map(([name, list]) => {
			const min = [0, 1, 2].map((i) => Math.min(...list.map((p) => p.min[i])));
			const max = [0, 1, 2].map((i) => Math.max(...list.map((p) => p.max[i])));
			const count = list.length > 1 ? ` ×${list.length}` : '';
			return [name, `${name}${count} ${min.map((v, i) => mm(max[i] - v)).join('×')} @${min.map((v, i) => mm((v + max[i]) / 2)).join(',')}`];
		})
	);
}

function waiting(state: BuildState): string | null {
	if (state.compiling) return 'building; ask for status in a moment';
	if (state.error) return `error: ${state.error}`;
	if (!state.parts.length) return 'nothing built yet';
	return null;
}

/** What a build came to; with `before`, the part lines told last time, only the parts that changed. */
export function report(state: BuildState, before?: Map<string, string>): string {
	const not = waiting(state);
	if (not) return not;
	const all = (key: 'min' | 'max', pick: (...v: number[]) => number) => [0, 1, 2].map((i) => pick(...state.parts.map((p) => p[key][i])));
	const [min, max] = [all('min', Math.min), all('max', Math.max)];
	const params = state.params.map((p) => `${p.name}=${p.value} [${p.min}..${p.max}]`).join(' ');
	const now = partLines(state.parts);
	let parts = [...now.values()];
	if (before && now.size > 2) {
		const changed = [...now].filter(([name, line]) => before.get(name) !== line).map(([, line]) => line);
		const gone = [...before.keys()].filter((name) => !now.has(name));
		const same = now.size - changed.length;
		parts = [...changed, ...(gone.length ? [`gone ${gone.join(', ')}`] : []), ...(same ? [`${same} parts as before`] : [])];
	}
	return [
		`built ${mm(state.elapsed / 1000)}s ${min.map((v, i) => mm(max[i] - v)).join('×')} mm`,
		...parts,
		...(state.contacts.length ? [contactLine(state.contacts)] : []),
		...(state.travels.length ? [travelLine(state.travels)] : []),
		...(state.print ? [printLine(state.print)] : []),
		...(params ? [`params ${params}`] : []),
		...state.warnings.map((w) => `! ${w}`)
	].join('\n');
}

/** One part: its line, volume and kind, how it meets the others and how it moves. */
export function partReport(state: BuildState, name: string): string {
	const not = waiting(state);
	if (not) return not;
	const list = byName(state.parts).get(name);
	if (!list) throw new Error(`No part «${name}». There are: ${[...byName(state.parts).keys()].join(', ')}`);
	const volume = list.reduce((sum, p) => sum + p.volume, 0);
	const kinds = [...new Set(list.map((p) => (p.kind === 'solid' ? 'exact solid' : 'smooth mesh')))].join(' and ');
	const meets = state.contacts.filter((c) => c.a === name || c.b === name);
	const moves = state.travels.filter((m) => m.name === name);
	return [
		partLines(list).get(name)!,
		`volume ${Math.round(volume)} mm³, ${kinds}`,
		// what it is made of, from its first copy: faces to mate with, holes and pegs to fit
		...factLines(facts(list[0].triangles)),
		...(meets.length ? [contactLine(meets)] : []),
		...(moves.length ? [travelLine(moves)] : []),
		...state.warnings.filter((w) => w.includes(`«${name}»`)).map((w) => `! ${w}`)
	].join('\n');
}
