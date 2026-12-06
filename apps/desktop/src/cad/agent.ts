// What other programs see of the CAD page. A model reads an answer after every build, so an answer is
// a few lines of plain text, and a change can be a few words of the program instead of all of it.
import { onDestroy, tick } from 'svelte';
import { pictures } from '../lib/scad';
import type { Look } from '../studio/chat/scad-run';
import { go } from '../lib/state.svelte';
import { applyEdits } from './source';
import { partLines, partReport, report, type BuildState } from './report';
import { stlOf, type BuiltPart } from './client';
import { MARK_COLOR } from './printing';

export type { CadParam } from './report';

export interface CadDesk {
	read(): BuildState & {
		title: string;
		code: string;
		program: string;
		stl: Uint8Array | null;
	};
	load(next: { title: string; code: string; program?: string }): void;
	setCode(code: string): void;
	setParams(values: Record<string, number>): void;
	compile(): Promise<void>;
	examples(): { id: string; label: string; code: string }[];
	programs(): { id: string; title: string; code: string }[];
	finish(): Promise<{ id: string }>;
}

let desk: CadDesk | null = null;

export function openCad(open: CadDesk) {
	desk = open;
	onDestroy(() => {
		if (desk === open) desk = null;
	});
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** The part lines a model was last told: after a change it hears what changed. */
let told: Map<string, string> | undefined;

/** What the build came to; `changes` answers with what changed since the last answer. */
function answer(d: CadDesk, changes: boolean) {
	const state = d.read();
	const text = report(state, changes ? told : undefined);
	if (!state.compiling && !state.error && state.parts.length) told = partLines(state.parts);
	return { text };
}

/** Waits for the build to stand still, up to what a client will sit through. */
async function built(d: CadDesk, changes: boolean) {
	await tick();
	for (let waited = 0; d.read().compiling && waited < 45_000; waited += 50) await sleep(50);
	return answer(d, changes);
}

async function open(args: Record<string, unknown>) {
	go('cad');
	for (let waited = 0; !desk && waited < 15_000; waited += 100) await sleep(100);
	if (!desk) throw new Error('The CAD page did not open.');
	const d = desk;
	const example = d.examples().find((e) => e.id === args.example);
	const saved = d.programs().find((p) => p.id === args.program);
	if (args.example && !example) throw new Error(`No example «${args.example}». There are: ${d.examples().map((e) => e.id).join(', ')}`);
	if (args.program && !saved) throw new Error(`No program «${args.program}».`);
	if (saved) d.load({ title: saved.title, code: saved.code, program: saved.id });
	else if (example) d.load({ title: example.label, code: example.code });
	else if (typeof args.code === 'string') d.load({ title: String(args.title ?? ''), code: args.code });
	const done = await built(d, false);
	const list = d.programs().map((p) => `${p.id} ${p.title}`);
	return { text: [done.text, `examples ${d.examples().map((e) => e.id).join(' ')}`, ...(list.length ? [`programs ${list.join(', ')}`] : [])].join('\n') };
}

function needed() {
	if (!desk) throw new Error('CAD is not open: call maker_cad_open first.');
	return desk;
}

async function set(args: Record<string, unknown>) {
	const d = needed();
	const { code } = d.read();
	if (Array.isArray(args.edits)) d.setCode(applyEdits(code, args.edits as { find: string; put: string }[]));
	else if (typeof args.code === 'string') d.setCode(args.code);
	if (args.params) {
		const known = d.read().params.map((p) => p.name);
		const asked = args.params as Record<string, number>;
		for (const name of Object.keys(asked)) if (!known.includes(name)) throw new Error(`No parameter «${name}». There are: ${known.join(', ') || 'none'}`);
		d.setParams(asked);
	}
	void d.compile();
	return built(d, true);
}

/** The print check's names for the marks, for the picture's key. */
const MARK_NAMES = ['fine', 'on the bed', 'short overhang or bridge', 'needs supports', 'wall under 0.8 mm'];

/** The parts' triangles sorted by their print marks: one coloured "part" a mark. */
function byMark(parts: BuiltPart[]): { name: string; color: string; triangles: Float32Array }[] {
	return MARK_COLOR.map((color, mark) => {
		const out: number[] = [];
		for (const p of parts) p.marks.forEach((m, t) => m === mark && out.push(...p.triangles.subarray(t * 9, t * 9 + 9)));
		return { name: MARK_NAMES[mark], color, triangles: Float32Array.from(out) };
	}).filter((p) => p.triangles.length);
}

async function view(args: Record<string, unknown>) {
	const { stl, parts } = needed().read();
	if (!stl) throw new Error('There is no built model to look at.');
	const cell = Math.min(Math.max(Number(args.cell) || 256, 128), 512);
	if (args.part && !parts.some((p) => p.name === args.part)) throw new Error(`No part «${args.part}». There are: ${[...new Set(parts.map((p) => p.name))].join(', ')}`);
	// the print check: the chosen part or all, coloured by what each face is to the printer
	const shown = args.print ? byMark(parts.filter((p) => !args.part || p.name === args.part)) : parts;
	const look = { views: args.views, section: args.section, part: args.print ? undefined : args.part } as Look;
	const picture = await pictures(args.print ? stlOf(shown) : stl, look, cell, shown.map((p) => ({ name: p.name, color: p.color, triangles: p.triangles.length / 9 })));
	const bytes = new Uint8Array(await picture.arrayBuffer());
	let text = '';
	for (let i = 0; i < bytes.length; i += 32_768) text += String.fromCharCode(...bytes.subarray(i, i + 32_768));
	return { png: btoa(text) };
}

export async function cadCall(call: string, args: Record<string, unknown>) {
	if (call === 'open') return open(args);
	if (call === 'set') return set(args);
	if (call === 'status') return typeof args.part === 'string' ? { text: partReport(needed().read(), args.part) } : answer(needed(), false);
	if (call === 'view') return view(args);
	if (call === 'finish') {
		const d = needed();
		if (!d.read().stl || d.read().error) throw new Error(d.read().error ?? 'There is no built model yet.');
		return { job: (await d.finish()).id };
	}
	throw new Error(`No call «${call}».`);
}
