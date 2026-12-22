import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { BEE_GEOMETRY, PIXEL_BEE_DATA, SWARM_PALETTE, swarmWorkerColor } from "./pixel-bee-data";

const REFERENCE = fileURLToPath(new URL("../../../../docs/swarm/design/PixelBee.tsx", import.meta.url));
const SOURCE = fileURLToPath(new URL("./pixel-bee-sprites.json", import.meta.url));
const MOBILE_COPIES = {
	ios: "../../../../apps/mobile/client-apple/VettaKit/Sources/VettaKit/App/PixelBeeSprites.swift",
	android:
		"../../../../apps/mobile/client-android/shared/src/commonMain/kotlin/org/vetta/android/domain/swarm/PixelBeeSprites.kt",
} as const;

/** The JSON a generated Swift or Kotlin file embeds in its raw string literal. */
function embeddedJson(platform: keyof typeof MOBILE_COPIES): string {
	const code = readFileSync(fileURLToPath(new URL(MOBILE_COPIES[platform], import.meta.url)), "utf8");
	const body = code.slice(code.indexOf('"""') + 3, code.lastIndexOf('"""')).trim();
	return platform === "android" ? body.replaceAll(`\${'$'}`, () => "$") : body;
}

/** Evaluates one object literal from the reference implementation. */
function referenceObject(source: string, declaration: string): unknown {
	const start = source.indexOf("{", source.indexOf(declaration));
	let depth = 0;
	for (let i = start; i < source.length; i++) {
		if (source[i] === "{") depth++;
		else if (source[i] === "}" && --depth === 0) return new Function(`return (${source.slice(start, i + 1)})`)();
	}
	throw new Error(`${declaration} not found`);
}

describe("pixel bee data", () => {
	const source = readFileSync(REFERENCE, "utf8");

	it("carries the design file's pixels unchanged", () => {
		expect(PIXEL_BEE_DATA.sprites).toEqual(referenceObject(source, "const SPRITES"));
		expect(PIXEL_BEE_DATA.wingDown).toEqual(referenceObject(source, "const WING_DOWN"));
		expect(PIXEL_BEE_DATA.glyphs).toEqual(referenceObject(source, "const GLYPHS"));
	});

	it("splits the raised wing out of the body exactly as the reference does", () => {
		expect(source).toContain("queen: ([x, y]) => x >= 10 && y <= 5");
		expect(source).toContain("worker: ([x, y]) => x >= 8 && y <= 6");
		expect(PIXEL_BEE_DATA.wingRegion).toEqual({ queen: { minX: 10, maxY: 5 }, worker: { minX: 8, maxY: 6 } });
		for (const kind of ["queen", "worker"] as const) {
			const drawn = [...BEE_GEOMETRY[kind].wingUp, ...BEE_GEOMETRY[kind].body].flatMap((group) => group.spans);
			const source = Object.values(PIXEL_BEE_DATA.sprites[kind]).flat();
			expect(drawn).toHaveLength(source.length);
		}
	});

	it("draws a rim only outside the bee", () => {
		for (const kind of ["queen", "worker"] as const) {
			const geometry = BEE_GEOMETRY[kind];
			const body = new Set(
				[...geometry.wingUp, ...geometry.body]
					.flatMap((group) => group.spans)
					.flatMap(([x, y, w]) => Array.from({ length: w }, (_, i) => `${x + i},${y}`)),
			);
			expect(geometry.rimUp.length).toBeGreaterThan(0);
			for (const [x, y] of geometry.rimUp) expect(body.has(`${x},${y}`)).toBe(false);
		}
	});

	it("draws the phones from the same file, byte for byte", () => {
		// Rerun packages/theme-ui/scripts/generate-mobile-pixel-bee.mjs when this fails.
		const source = readFileSync(SOURCE, "utf8").trimEnd();
		expect(embeddedJson("ios")).toBe(source);
		expect(embeddedJson("android")).toBe(source);
	});

	it("gives workers palette colours in dispatch order and never reuses one within sixteen", () => {
		expect(SWARM_PALETTE).toHaveLength(16);
		const colors = Array.from({ length: 16 }, (_, index) => swarmWorkerColor(index));
		expect(new Set(colors).size).toBe(16);
		expect(colors[0]).toBe("#EC3B62");
		expect(PIXEL_BEE_DATA.colors.coordinator).toBe("#F5B82E");
		expect(PIXEL_BEE_DATA.colors.retired).toBe("#8A8F98");
	});
});
