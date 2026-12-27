import { describe, expect, it } from 'vitest';
import { PART_COLOURS } from '../studio/tools/shared/threemf';
import { light, MOST_PLACES, nudge, partColour, put, written, type Place } from './points';

describe('places pointed at on a picture', () => {
	it('go to a job as shares of the picture, in the order they were put', () => {
		expect(written(put(put([], 0.25, 0.5), 1 / 3, 0))).toBe('0.2500,0.5000;0.3333,0.0000');
		expect(written([])).toBe('');
	});

	it('stay on the picture, however far a click or an arrow goes', () => {
		expect(put([], 1.02, -0.1)).toEqual([[1, 0]]);
		expect(nudge([[0.5, 0.995], [0.2, 0.2]], 0, 0, 0.01)).toEqual([[0.5, 1], [0.2, 0.2]]);
	});

	it('are no more than the model makes', () => {
		const full = Array.from({ length: MOST_PLACES }, (): Place => [0.5, 0.5]);
		expect(put(full, 0.1, 0.1)).toBe(full);
	});

	it('wear the colour their part will have, with a number that reads on it', () => {
		expect(partColour(1).fill).toBe(PART_COLOURS[1]);
		expect(partColour(PART_COLOURS.length).fill).toBe(PART_COLOURS[0]);
		for (const [i, colour] of PART_COLOURS.entries()) {
			const ink = partColour(i).ink === '#000' ? 0 : 1;
			const [hi, lo] = [Math.max(ink, light(colour)), Math.min(ink, light(colour))];
			expect((hi + 0.05) / (lo + 0.05), colour).toBeGreaterThanOrEqual(4.5);
		}
	});
});
