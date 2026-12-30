import { describe, expect, it } from "vitest";
import { parseGitHubAddress, refCandidates } from "./github-address";

describe("parseGitHubAddress", () => {
	it.each([
		["openvetta/plugins", { owner: "openvetta", repo: "plugins" }],
		["  https://github.com/openvetta/plugins.git ", { owner: "openvetta", repo: "plugins" }],
		["git@github.com:openvetta/plugins.git", { owner: "openvetta", repo: "plugins" }],
		["github.com/a/b?tab=readme#install", { owner: "a", repo: "b" }],
		[
			"https://github.com/a/b/tree/main/packages/vetta",
			{ owner: "a", repo: "b", refPath: ["main", "packages", "vetta"] },
		],
		["https://github.com/a/b/blob/main/x/plugin.json", { owner: "a", repo: "b", refPath: ["main", "x"] }],
		["https://github.com/a/b/releases/tag/foo%2Fv1", { owner: "a", repo: "b", releaseTag: "foo/v1" }],
		["https://github.com/a/b/releases/download/v1/b.vettapkg", { owner: "a", repo: "b", releaseTag: "v1" }],
		["https://github.com/a/b/issues/3", { owner: "a", repo: "b" }],
	])("reads %s", (input, expected) => {
		expect(parseGitHubAddress(input)).toEqual(expected);
	});

	it.each([
		"",
		"plugins",
		"https://gitlab.com/a/b",
		"https://github.com/a",
		"a/..",
		"https://github.com/a/b/tree/main/../x",
	])("rejects %j", (input) => {
		expect(parseGitHubAddress(input)).toBeNull();
	});

	it("tries longer branch names, because a branch may contain slashes", () => {
		expect(refCandidates({ owner: "a", repo: "b", refPath: ["feat", "x", "dir"] })).toEqual([
			{ ref: "feat", directory: "x/dir" },
			{ ref: "feat/x", directory: "dir" },
			{ ref: "feat/x/dir" },
		]);
	});
});
