import { describe, expect, test } from "vitest";
import type { HastElement, HastRoot, HastText } from "./nodes";
import { rehypeStreamingChunks } from "./streaming";

function text(value: string): HastText {
	return { type: "text", value } as HastText;
}

function paragraph(...children: Array<HastText | HastElement>): HastElement {
	return { type: "element", tagName: "p", properties: {}, children } as HastElement;
}

function chunkClasses(root: HastRoot): string[][] {
	const out: string[][] = [];
	const walk = (node: HastRoot | HastElement): void => {
		for (const child of node.children) {
			if (child.type !== "element") continue;
			const className = (child.properties?.className as string[] | undefined) ?? [];
			if (className.includes("streaming-chunk")) out.push(className);
			walk(child);
		}
	};
	walk(root);
	return out;
}

describe("rehypeStreamingChunks", () => {
	test("tags the newest phrases by age so the trail brightens one tier per reveal, without animation", () => {
		const tree = { type: "root", children: [paragraph(text("One, two, three, four, five, six."))] } as HastRoot;
		rehypeStreamingChunks()(tree);
		expect(chunkClasses(tree)).toEqual([
			["streaming-chunk"],
			["streaming-chunk"],
			["streaming-chunk", "streaming-chunk-age-4"],
			["streaming-chunk", "streaming-chunk-age-3"],
			["streaming-chunk", "streaming-chunk-age-2"],
			["streaming-chunk", "streaming-chunk-age-1"],
		]);
	});

	test("a single phrase is the newest tier and nothing else is tagged", () => {
		const tree = { type: "root", children: [paragraph(text("Hello."))] } as HastRoot;
		rehypeStreamingChunks()(tree);
		expect(chunkClasses(tree)).toEqual([["streaming-chunk", "streaming-chunk-age-1"]]);
	});

	test("the trail continues across block boundaries", () => {
		const tree = {
			type: "root",
			children: [paragraph(text("First, second.")), paragraph(text("Third."))],
		} as HastRoot;
		rehypeStreamingChunks()(tree);
		expect(chunkClasses(tree)).toEqual([
			["streaming-chunk", "streaming-chunk-age-3"],
			["streaming-chunk", "streaming-chunk-age-2"],
			["streaming-chunk", "streaming-chunk-age-1"],
		]);
	});
});
