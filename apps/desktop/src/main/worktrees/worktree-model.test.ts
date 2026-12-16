import { describe, expect, it } from "vitest";
import { parseGitHubRemoteUrl, pickGitHubRemote, pullRequestBranch, uniqueBranchName } from "./worktree-model.js";

describe("GitHub remotes", () => {
	it("reads owner and repository from the URL forms git accepts", () => {
		for (const url of [
			"https://github.com/acme/widgets.git",
			"https://token@github.com/acme/widgets",
			"git@github.com:acme/widgets.git",
			"ssh://git@github.com/acme/widgets.git",
		]) {
			expect(parseGitHubRemoteUrl(url)).toEqual({ owner: "acme", repo: "widgets" });
		}
		expect(parseGitHubRemoteUrl("https://gitlab.com/acme/widgets.git")).toBeNull();
	});

	it("prefers upstream in a fork, then origin, then any GitHub remote", () => {
		const config = [
			"remote.mine.url git@github.com:me/widgets.git",
			"remote.origin.url git@github.com:me/widgets.git",
			"remote.upstream.url https://github.com/acme/widgets.git",
		].join("\n");
		expect(pickGitHubRemote(config)).toEqual({ remote: "upstream", owner: "acme", repo: "widgets" });
		expect(
			pickGitHubRemote("remote.mirror.url https://example.com/x.git\nremote.gh.url git@github.com:a/b.git"),
		).toEqual({ remote: "gh", owner: "a", repo: "b" });
		expect(pickGitHubRemote("remote.origin.url /srv/repo.git")).toBeNull();
	});
});

describe("branch names", () => {
	it("keeps a pull request's own branch name, and puts a fork's on pr/<n>", () => {
		expect(pullRequestBranch({ number: 7, headRef: "feature-x", crossRepository: false })).toBe("feature-x");
		expect(pullRequestBranch({ number: 9, headRef: "main", crossRepository: true })).toBe("pr/9");
	});

	it("numbers a generated name that is taken", () => {
		expect(uniqueBranchName("fix", new Set())).toBe("vetta/fix");
		expect(uniqueBranchName("fix", new Set(["vetta/fix", "vetta/fix-2"]))).toBe("vetta/fix-3");
	});
});
