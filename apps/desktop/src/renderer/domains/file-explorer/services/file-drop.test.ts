import { describe, expect, it } from "vitest";
import { isProjectInternalDrop, selectMovablePaths } from "./file-drop";

describe("isProjectInternalDrop", () => {
	it("recognizes files inside a project with mixed Windows separators and casing", () => {
		expect(
			isProjectInternalDrop(["C:\\Work\\Project\\src\\index.ts", "c:/work/project/README.md"], "C:\\work\\project"),
		).toBe(true);
	});

	it("rejects sibling and mixed external paths", () => {
		expect(isProjectInternalDrop(["/work/project-a/file.ts"], "/work/project")).toBe(false);
		expect(isProjectInternalDrop(["/work/project/file.ts", "/desktop/note.txt"], "/work/project")).toBe(false);
		expect(isProjectInternalDrop([], "/work/project")).toBe(false);
	});
});

describe("selectMovablePaths", () => {
	it("原地松手不移动：文件已经在目标文件夹里，或文件夹放回自己身上", () => {
		expect(selectMovablePaths(["/p/src/a.ts"], "/p/src")).toEqual([]);
		expect(selectMovablePaths(["/p/src"], "/p/src")).toEqual([]);
		expect(selectMovablePaths(["/p/src"], "/p/src/deep")).toEqual([]);
		expect(selectMovablePaths(["C:\\P\\Src\\a.ts"], "c:/p/src")).toEqual([]);
	});

	it("移到别的文件夹时，跟着所选文件夹一起走的子项不重复移动", () => {
		expect(selectMovablePaths(["/p/src", "/p/src/a.ts", "/p/src-b.ts"], "/p/docs")).toEqual([
			"/p/src",
			"/p/src-b.ts",
		]);
	});
});
