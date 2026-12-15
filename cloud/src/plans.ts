/**
 * Plan limits (plan §5 and §15; owner, 2026-12-14). Sizes are decimal bytes.
 *
 * The API checks what it can see without unpacking: the package header and its total size. The
 * per-file-type limits apply to the files inside a package, so the app and the cloud's upload
 * screen check them before sending (they have the files); the total limit backs them up here.
 */
export interface Plan {
	storage: number;
	maxPart: number;
	perType: { step: number; pdf: number; dxf: number; image: number };
	/** Saved versions kept per part, counting the current one; versions kept permanently are extra (plan §9). */
	versions: number;
}

export const PLANS: Record<"free" | "pro", Plan> = {
	free: { storage: 1_000_000_000, maxPart: 50_000_000, perType: { step: 50_000_000, pdf: 25_000_000, dxf: 25_000_000, image: 10_000_000 }, versions: 1 },
	pro: { storage: 25_000_000_000, maxPart: 250_000_000, perType: { step: 250_000_000, pdf: 100_000_000, dxf: 100_000_000, image: 25_000_000 }, versions: 10 },
};

/** Is this a Portable Part package (docs/ppf-spec.md §3) within the plan's size? */
export function checkPackage(bytes: Uint8Array, plan: Plan): { status: number; error: string } | null {
	if (bytes.length < 3) return { status: 400, error: "That isn't a Portable Part." };
	if (bytes.length > plan.maxPart) return { status: 413, error: `Parts can be up to ${plan.maxPart / 1_000_000} MB on your plan.` };
	if (bytes[0] !== 1) return { status: 400, error: "That isn't a Portable Part (unknown format version)." };
	const codec = bytes[1] & 0x0f;
	if (codec !== 0 && codec !== 1) return { status: 400, error: "That isn't a Portable Part (unknown compression)." };
	return null;
}
