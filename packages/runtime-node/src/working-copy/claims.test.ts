import { describe, expect, it } from "vitest";
import { normalizeClaimPath, WriteClaims } from "./claims.js";

describe("write claims", () => {
	it("lets a worker write only inside what it claimed", () => {
		const claims = new WriteClaims();

		expect(claims.claim("ada", ["src/ui/", "README.md"])).toEqual({
			status: "claimed",
			paths: ["src/ui", "README.md"],
		});

		expect(claims.allows("ada", "src/ui/button.tsx")).toBe(true);
		expect(claims.allows("ada", "README.md")).toBe(true);
		expect(claims.allows("ada", "src/core.ts")).toBe(false);
		expect(claims.allows("bob", "src/ui/button.tsx")).toBe(false);
	});

	it("refuses a claim overlapping another worker's, all or nothing", () => {
		const claims = new WriteClaims();
		claims.claim("ada", ["src/ui"]);

		expect(claims.claim("bob", ["docs", "src/ui/button.tsx"])).toEqual({
			status: "taken",
			path: "src/ui/button.tsx",
			heldBy: { owner: "ada", path: "src/ui" },
		});
		expect(claims.claim("bob", ["src"])).toMatchObject({ status: "taken", heldBy: { owner: "ada" } });
		expect(claims.claim("bob", ["."])).toMatchObject({ status: "taken" });
		expect(claims.allows("bob", "docs/guide.md")).toBe(false);

		// Neighbours that only share a prefix do not overlap.
		expect(claims.claim("bob", ["src/uikit"])).toMatchObject({ status: "claimed" });
		// A worker may widen its own claim.
		expect(claims.claim("ada", ["src/ui/deep"])).toMatchObject({ status: "claimed" });
	});

	it("refuses paths outside the directory", () => {
		const claims = new WriteClaims();

		expect(claims.claim("ada", ["../elsewhere"])).toEqual({ status: "outside", path: "../elsewhere" });
		expect(claims.claim("ada", ["/etc/hosts"])).toMatchObject({ status: "outside" });
		expect(claims.claim("ada", ["C:\\Windows"])).toMatchObject({ status: "outside" });
		expect(claims.allows("ada", "src/../../x")).toBe(false);
	});

	it("frees paths on release, and everything when a worker retires", () => {
		const claims = new WriteClaims();
		claims.claim("ada", ["src/ui", "docs"]);

		claims.release("ada", ["docs/"]);
		expect(claims.claim("bob", ["docs/guide.md"])).toMatchObject({ status: "claimed" });
		expect(claims.allows("ada", "src/ui/a.ts")).toBe(true);

		claims.release("ada");
		expect(claims.claim("bob", ["src"])).toMatchObject({ status: "claimed" });
	});

	it("survives a round trip through its persisted list", () => {
		const claims = new WriteClaims();
		claims.claim("ada", ["src"]);

		const restored = new WriteClaims(claims.list());

		expect(restored.claim("bob", ["src/a.ts"])).toMatchObject({ status: "taken" });
	});

	it("normalizes paths the way a worker may write them", () => {
		expect(normalizeClaimPath("./src//ui/")).toBe("src/ui");
		expect(normalizeClaimPath("src\\ui")).toBe("src/ui");
		expect(normalizeClaimPath("")).toBe(".");
		expect(normalizeClaimPath("a/../..")).toBeNull();
	});
});
