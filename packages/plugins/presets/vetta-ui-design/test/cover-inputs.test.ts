import { describe, expect, it } from "vitest";
import { coverInputsKey } from "../src/canvas/cover-inputs";

const DESIGN = "/work/design.vetd";

/** 一张假的 jpeg data URL：文件头固定，内容体由 body 决定。 */
function jpeg(body: string): string {
	return `data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQABAAD${body.repeat(200)}`;
}

const frames = [
	{ id: "a", x: 0, y: 0, width: 1440, height: 900 },
	{ id: "b", x: 1600, y: 0, width: 390, height: 844 },
];
const rasters = new Map([
	["a", jpeg("AAAA")],
	["b", jpeg("BBBB")],
]);
const rasterOf = (frameId: string): string | null => rasters.get(frameId) ?? null;

describe("coverInputsKey", () => {
	it("stays the same across selection, pan and zoom, which only hand over new references", () => {
		const before = coverInputsKey(DESIGN, frames, rasterOf);
		// 选中后重截出来的同一张图、量完高度换出来的新数组：引用全换了，内容没变。
		const copies = frames.map((entry) => ({ ...entry }));
		const recaptured = new Map([...rasters].map(([id, url]) => [id, `${url.slice(0, 10)}${url.slice(10)}`]));
		expect(coverInputsKey(DESIGN, copies, (frameId) => recaptured.get(frameId) ?? null)).toBe(before);
	});

	it("changes when a frame moves or is resized", () => {
		const before = coverInputsKey(DESIGN, frames, rasterOf);
		expect(coverInputsKey(DESIGN, [{ ...frames[0], x: 10 }, frames[1]], rasterOf)).not.toBe(before);
		expect(coverInputsKey(DESIGN, [frames[0], { ...frames[1], height: 2000 }], rasterOf)).not.toBe(before);
	});

	it("changes when a frame is added or removed", () => {
		const before = coverInputsKey(DESIGN, frames, rasterOf);
		expect(coverInputsKey(DESIGN, frames.slice(0, 1), rasterOf)).not.toBe(before);
		expect(coverInputsKey(DESIGN, [...frames, { id: "c", x: 0, y: 1000, width: 10, height: 10 }], rasterOf)).not.toBe(
			before,
		);
	});

	it("changes when a frame gets its first bitmap or a different one", () => {
		const before = coverInputsKey(DESIGN, frames, rasterOf);
		expect(coverInputsKey(DESIGN, frames, (frameId) => (frameId === "a" ? rasterOf(frameId) : null))).not.toBe(before);
		// 等长、文件头相同、只有内容体不同：重新截出来的新内容。
		expect(coverInputsKey(DESIGN, frames, (frameId) => (frameId === "b" ? jpeg("CCCC") : rasterOf(frameId)))).not.toBe(
			before,
		);
	});

	it("belongs to one design", () => {
		expect(coverInputsKey("/work/other.vetd", frames, rasterOf)).not.toBe(coverInputsKey(DESIGN, frames, rasterOf));
	});
});
