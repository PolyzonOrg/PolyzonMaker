<script lang="ts">
	/** The photo with a numbered dot on each part to make: a click puts one, a click on a dot takes it away.
	 *  A dot has no tooltip: the pointer is on it right after the click, and it would cover the parts still to mark. */
	import { t } from '../lib/i18n.svelte';
	import { MOST_PLACES, nudge, partColour, put, type Place } from '../lib/points';

	let { src, places = $bindable() }: { src: string; places: Place[] } = $props();

	const ARROWS: Record<string, Place> = { ArrowLeft: [-0.01, 0], ArrowRight: [0.01, 0], ArrowUp: [0, -0.01], ArrowDown: [0, 0.01] };

	function point(e: MouseEvent & { currentTarget: HTMLElement }) {
		// Enter and Space press the photo at no place: the dot goes to the middle, and arrows take it from there
		if (!e.detail) return void (places = put(places, 0.5, 0.5));
		const box = e.currentTarget.getBoundingClientRect();
		places = put(places, (e.clientX - box.left) / box.width, (e.clientY - box.top) / box.height);
	}

	function move(e: KeyboardEvent, i: number) {
		const step = ARROWS[e.key];
		if (!step) return;
		e.preventDefault();
		places = nudge(places, i, ...step);
	}
</script>

<div class="picker">
	<button class="sheet" aria-label={t('create.point')} aria-disabled={places.length >= MOST_PLACES} onclick={point}><img {src} alt="" draggable="false" /></button>
	{#each places as [x, y], i (i)}
		{@const colour = partColour(i)}
		<button
			class="dot"
			style:left="{x * 100}%"
			style:top="{y * 100}%"
			style:background={colour.fill}
			style:color={colour.ink}
			aria-label={t('create.pointAt', { n: i + 1 })}
			onclick={() => (places = places.filter((_, k) => k !== i))}
			onkeydown={(e) => move(e, i)}>{i + 1}</button
		>
	{/each}
</div>

<style>
	.picker {
		position: relative;
		justify-self: center;
		max-width: 100%;
		animation: enter 0.2s var(--ease);
	}

	.sheet {
		display: block;
		border-radius: var(--r);
		cursor: crosshair;
	}

	.sheet[aria-disabled='true'] {
		cursor: default;
	}

	.sheet img {
		display: block;
		max-width: 100%;
		max-height: min(40vh, 420px);
		border-radius: inherit;
		background: var(--surface-3);
	}

	/* two rings, one light and one dark: a dot stands out on any photo */
	.dot {
		position: absolute;
		width: 26px;
		height: 26px;
		display: grid;
		place-items: center;
		translate: -50% -50%;
		border: 2px solid var(--bg);
		outline: 1px solid var(--ink);
		border-radius: 50%;
		font-size: 12px;
		font-weight: 600;
		line-height: 1;
	}

	.dot:focus-visible {
		outline-width: 3px;
	}
</style>
