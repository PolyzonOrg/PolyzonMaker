import { afterEach, expect, it, vi } from 'vitest';
import { whileBusy } from './wait';

afterEach(() => void vi.useRealTimers());

it('gives up by the clock, however late each nap ends', async () => {
	vi.useFakeTimers();
	const from = Date.now();
	// a window drawing a large model wakes 30 ms late every time
	const done = whileBusy(() => (vi.setSystemTime(Date.now() + 30), true), 45_000).then(() => Date.now() - from);
	await vi.runAllTimersAsync();
	expect(await done).toBeLessThan(45_200);
});

it('ends as soon as the work does', async () => {
	vi.useFakeTimers();
	let left = 3;
	const from = Date.now();
	const done = whileBusy(() => left-- > 0, 45_000).then(() => Date.now() - from);
	await vi.runAllTimersAsync();
	expect(await done).toBe(150);
});
