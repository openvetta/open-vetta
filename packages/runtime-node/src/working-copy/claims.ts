import { posix } from "node:path";

/**
 * Write claims (ADR-0181): when a directory cannot be copied, workers share it and
 * claim the files or folders they will write first. Two claims overlap when they
 * name the same path or one contains the other. Paths are relative to the
 * coordinator's directory; `.` claims all of it.
 */

export interface WriteClaim {
	readonly owner: string;
	/** Normalized, `/`-separated, relative; `.` for the whole directory. */
	readonly path: string;
}

export type ClaimResult =
	| { readonly status: "claimed"; readonly paths: readonly string[] }
	/** Overlaps another worker's claim; nothing was claimed. */
	| { readonly status: "taken"; readonly path: string; readonly heldBy: WriteClaim }
	/** Absolute, or reaches outside the directory; nothing was claimed. */
	| { readonly status: "outside"; readonly path: string };

export class WriteClaims {
	private claims: WriteClaim[];

	constructor(claims: readonly WriteClaim[] = []) {
		this.claims = [...claims];
	}

	/** All or nothing: either every path is claimed for `owner`, or none is. */
	claim(owner: string, paths: readonly string[]): ClaimResult {
		const normalized: string[] = [];
		for (const path of paths) {
			const clean = normalizeClaimPath(path);
			if (clean === null) return { status: "outside", path };
			const heldBy = this.claims.find((claim) => claim.owner !== owner && overlaps(claim.path, clean));
			if (heldBy) return { status: "taken", path, heldBy };
			normalized.push(clean);
		}
		for (const path of normalized) {
			if (!this.claims.some((claim) => claim.owner === owner && claim.path === path)) {
				this.claims.push({ owner, path });
			}
		}
		return { status: "claimed", paths: normalized };
	}

	/** Release `owner`'s claims on `paths`, or all of them (a worker retiring). */
	release(owner: string, paths?: readonly string[]): void {
		const released = paths?.map(normalizeClaimPath);
		this.claims = this.claims.filter(
			(claim) => claim.owner !== owner || (released !== undefined && !released.includes(claim.path)),
		);
	}

	/** Whether `owner` may write `path`: it sits inside one of the owner's claims. */
	allows(owner: string, path: string): boolean {
		const clean = normalizeClaimPath(path);
		if (clean === null) return false;
		return this.claims.some((claim) => claim.owner === owner && contains(claim.path, clean));
	}

	/** For persistence. */
	list(): readonly WriteClaim[] {
		return [...this.claims];
	}
}

/** `src/./a//b/` becomes `src/a/b`; null for an absolute path or one leaving the directory. */
export function normalizeClaimPath(path: string): string | null {
	const slashed = path.replaceAll("\\", "/");
	if (slashed.startsWith("/") || /^[A-Za-z]:/.test(slashed)) return null;
	const clean = posix.normalize(slashed).replace(/\/+$/, "");
	if (clean === ".." || clean.startsWith("../")) return null;
	return clean === "" ? "." : clean;
}

function contains(parent: string, child: string): boolean {
	return parent === "." || child === parent || child.startsWith(`${parent}/`);
}

function overlaps(a: string, b: string): boolean {
	return contains(a, b) || contains(b, a);
}
