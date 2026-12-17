/**
 * Copies the swarm's pixel bee data into the iOS and Android sources, unchanged, so all three
 * clients draw from one file (docs/swarm/ui.md「素材」). `src/swarm/pixel-bee-data.test.ts` fails
 * when a copy drifts from the source.
 * Run: bun packages/theme-ui/scripts/generate-mobile-pixel-bee.mjs
 */
import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../..");
const SOURCE = "packages/theme-ui/src/swarm/pixel-bee-sprites.json";
const SWIFT = "apps/mobile/client-apple/VettaKit/Sources/VettaKit/App/PixelBeeSprites.swift";
const KOTLIN = "apps/mobile/client-android/shared/src/commonMain/kotlin/org/vetta/android/domain/swarm/PixelBeeSprites.kt";

const header = `Generated from ${SOURCE} by packages/theme-ui/scripts/generate-mobile-pixel-bee.mjs. Do not edit.`;
const json = (await readFile(path.join(repo, SOURCE), "utf8")).trimEnd();
if (json.includes('"""')) throw new Error("the pixel data cannot sit inside a raw string literal");

const swift = `// ${header}

/// The swarm's pixel bees, shared with the desktop and Android. Never edit the pixels.
enum PixelBeeSprites {
	static let json = #"""
${json}
"""#
}
`;

// Kotlin raw strings have no escapes; \`$\` is the only character they would read as a template.
const kotlin = `// ${header}
package org.vetta.android.domain.swarm

/** The swarm's pixel bees, shared with the desktop and iOS. Never edit the pixels. */
internal const val PIXEL_BEE_SPRITES_JSON: String = """
${json.replaceAll("$", () => "${'$'}")}
"""
`;

await writeFile(path.join(repo, SWIFT), swift);
await writeFile(path.join(repo, KOTLIN), kotlin);
console.log(`wrote ${SWIFT}\nwrote ${KOTLIN}`);
