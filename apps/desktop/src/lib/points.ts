/**
 * The places a person points at on a picture, one on each part the model is to make (FlexPart). They are shares
 * of the picture's width and height, so the size it is shown at does not matter.
 */
import { PART_COLOURS } from '../studio/tools/shared/threemf';

export type Place = [x: number, y: number];

/** The most parts the model makes at once (jobs.rs `points_fit`) */
export const MOST_PLACES = 16;

const share = (v: number) => Math.min(Math.max(v, 0), 1);

export const put = (places: Place[], x: number, y: number): Place[] => (places.length < MOST_PLACES ? [...places, [share(x), share(y)]] : places);

export const nudge = (places: Place[], at: number, dx: number, dy: number): Place[] => places.map(([x, y], i) => (i === at ? [share(x + dx), share(y + dy)] : [x, y]));

/** As a job carries them */
export const written = (places: Place[]) => places.map((p) => p.map((v) => v.toFixed(4)).join(',')).join(';');

/** The colour a part has in the result (runner.py `flexpart`), and black or white to write on it, whichever reads. */
export function partColour(at: number): { fill: string; ink: string } {
	const fill = PART_COLOURS[at % PART_COLOURS.length];
	return { fill, ink: light(fill) > 0.18 ? '#000' : '#fff' };
}

/** Relative luminance, WCAG 2.2: over 0.18 black reads better on it than white. */
export function light(hex: string) {
	const [r, g, b] = [1, 3, 5].map((k) => parseInt(hex.slice(k, k + 2), 16) / 255).map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
	return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
