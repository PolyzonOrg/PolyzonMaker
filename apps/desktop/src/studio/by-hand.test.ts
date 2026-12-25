import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { expect, it } from 'vitest';
import { BY_HAND } from './by-hand';

const TOOLS = fileURLToPath(new URL('./tools/', import.meta.url));
const read = (file: string) => readFileSync(TOOLS + file, 'utf8');
/** A tool's own pages, and a neighbour's it is made of: the key fob is the nameplate's TagTool. */
const pages = (slug: string) =>
	readdirSync(TOOLS + slug)
		.filter((f) => f.endsWith('.svelte'))
		.map((f) => read(`${slug}/${f}`))
		.flatMap((page) => [page, ...[...page.matchAll(/from '\.\.\/([\w-]+\/\w+\.svelte)'/g)].map((m) => read(m[1]))]);

it('is every tool without the shared form, and no other: an agent that opened one waited half a minute to hear that none is open', () => {
	const slugs = readdirSync(TOOLS, { withFileTypes: true }).filter((d) => d.isDirectory() && readdirSync(TOOLS + d.name).includes('Tool.svelte')).map((d) => d.name);
	expect(slugs.length).toBeGreaterThan(90);
	expect(slugs.filter((slug) => !pages(slug).some((page) => /ToolShell|openBench/.test(page))).sort()).toEqual([...BY_HAND].sort());
});
