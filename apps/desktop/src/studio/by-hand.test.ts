import { expect, it } from 'vitest';
import { BY_HAND } from './by-hand';

/** The tools' pages as text, by `<tool>/<page>.svelte` */
const pages = Object.fromEntries(Object.entries(import.meta.glob<string>('./tools/*/*.svelte', { query: '?raw', import: 'default', eager: true })).map(([path, text]) => [path.slice('./tools/'.length), text]));

/** Whether a page has the shared form, its own or a neighbour's: the key fob is the nameplate's TagTool. */
const formed = (page: string): boolean => /ToolShell|openBench/.test(pages[page] ?? '') || [...(pages[page] ?? '').matchAll(/from '\.\.\/([\w-]+\/\w+\.svelte)'/g)].some((m) => /ToolShell|openBench/.test(pages[m[1]] ?? ''));

it('is every tool without the shared form, and no other: an agent that opened one waited half a minute to hear that none is open', () => {
	const slugs = Object.keys(pages).filter((page) => page.endsWith('/Tool.svelte')).map((page) => page.split('/')[0]);
	expect(slugs.length).toBeGreaterThan(90);
	expect(slugs.filter((slug) => !Object.keys(pages).some((page) => page.startsWith(`${slug}/`) && formed(page))).sort()).toEqual([...BY_HAND].sort());
});
