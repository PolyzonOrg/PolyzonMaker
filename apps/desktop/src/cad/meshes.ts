/**
 * A build's parts as triangles, with their volumes. A moved or turned copy shares its source's geometry
 * (program.ts asks OpenCascade for that), yet OpenCascade triangulates every copy again: the 65 keys of a
 * laptop cost 2.4 s. Here a copy takes the mesh of the first part made of the same geometry, put where
 * the copy stands, and its volume.
 */
import * as replicad from 'replicad';
import type { Manifold } from 'manifold-3d';
import type { CadPart } from '../studio/cad/program';
import { fromManifold } from '../studio/tools/solid';

export interface Quality {
	tolerance: number;
	angularTolerance: number;
}

interface Topo {
	IsPartner(other: Topo): boolean;
	Orientation(): unknown;
	Location(): { IsIdentity(): boolean; Transformation(): { Value(row: number, col: number): number; ScaleFactor(): number; IsNegative(): boolean } };
}

/** A place as a 3×4 matrix by rows. */
type Place = number[];
const HOME: Place = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0];

/** Where a shape stands, when that is a motion without scaling or mirroring; else null, and nothing is shared. */
function placeOf(w: Topo): Place | null {
	const location = w.Location();
	if (location.IsIdentity()) return HOME;
	const t = location.Transformation();
	if (Math.abs(t.ScaleFactor() - 1) > 1e-9 || t.IsNegative()) return null;
	return [1, 2, 3].flatMap((row) => [1, 2, 3, 4].map((col) => t.Value(row, col)));
}

/** The motion back: the rotation turned over, the shift undone. */
function back(m: Place): Place {
	const r = (i: number, j: number) => m[j * 4 + i];
	return [0, 1, 2].flatMap((i) => [r(i, 0), r(i, 1), r(i, 2), -(r(i, 0) * m[3] + r(i, 1) * m[7] + r(i, 2) * m[11])]);
}

function placed(m: Place, points: Float32Array): Float32Array {
	if (m === HOME) return points.slice();
	const out = new Float32Array(points.length);
	for (let i = 0; i < points.length; i += 3) {
		const [x, y, z] = [points[i], points[i + 1], points[i + 2]];
		for (let k = 0; k < 3; k++) out[i + k] = m[k * 4] * x + m[k * 4 + 1] * y + m[k * 4 + 2] * z + m[k * 4 + 3];
	}
	return out;
}

const sameSide = (a: unknown, b: unknown) => ((a as { value?: unknown })?.value ?? a) === ((b as { value?: unknown })?.value ?? b);

/** Meshes the parts of one build at one quality, each geometry once. */
export function mesher(quality: Quality) {
	const made: Array<{ w: Topo; local: Float32Array; volume: number }> = [];
	return (part: CadPart): { triangles: Float32Array; volume: number } => {
		const shape = part.shape;
		if (shape instanceof replicad.MeshShape) return { triangles: fromManifold((shape as unknown as { wrapped: Manifold }).wrapped), volume: Math.abs(shape.volume()) };
		const w = (shape as unknown as { wrapped: Topo }).wrapped;
		const place = placeOf(w);
		const twin = place && made.find((m) => m.w.IsPartner(w) && sameSide(m.w.Orientation(), w.Orientation()));
		if (place && twin) return { triangles: placed(place, twin.local), volume: twin.volume };
		const { vertices, triangles } = shape.mesh(quality) as { vertices: number[]; triangles: number[] };
		const out = new Float32Array(triangles.length * 3);
		triangles.forEach((v, i) => out.set([vertices[v * 3], vertices[v * 3 + 1], vertices[v * 3 + 2]], i * 3));
		const volume = Math.abs(replicad.measureVolume(shape));
		if (place) made.push({ w, local: placed(back(place), out), volume });
		return { triangles: out, volume };
	};
}
