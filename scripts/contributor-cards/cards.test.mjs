import { generateKeyPairSync } from "node:crypto";
import { describe, expect, it } from "vitest";
import {
	buildCards,
	buildRecentCommits,
	emailsToResolve,
	extendRegistry,
	groupByUser,
	parseGitLog,
	signingPayload,
	verifyCards,
} from "./cards.mjs";

const { privateKey, publicKey } = generateKeyPairSync("ed25519");
const h = (n) => String(n).padStart(40, "0");
const noIdentities = { schema: 1, emails: {} };
const emptyRegistry = { schema: 1, entries: [] };

/** Newest first, like `git log`. */
const log = (rows) =>
	parseGitLog(rows.map(([n, email, date, subject]) => [h(n), email, date, subject].join("\x1f")).join("\n"));
const identities = {
	schema: 1,
	emails: {
		"alice@work.example": { id: 1, login: "alice" },
		"bob@x.example": { id: 2, login: "bob" },
		"carol@x.example": { id: 3, login: "carol" },
	},
};

function build({ commits, registry = emptyRegistry, core = [], sinceOf = () => null, ids = identities }) {
	const { users } = groupByUser(commits, ids);
	const next = extendRegistry(registry, users);
	const cards = buildCards({ registry: next, users, coreIds: new Set(core), sinceOf, privateKey });
	return { users, registry: next, cards };
}

describe("groupByUser", () => {
	const commits = log([
		[5, "1+alice@users.noreply.github.com", "2026-03-05", "e"],
		[4, "bob@x.example", "2026-03-04", "d"],
		[3, "alice@work.example", "2026-03-03", "c"],
		[2, "49699333+dependabot[bot]@users.noreply.github.com", "2026-03-02", "b"],
		[1, "alice@work.example", "2026-03-01", "a"],
	]);

	it("merges two emails of one GitHub user id and keeps the first commit first", () => {
		const { users } = groupByUser(commits, identities);
		const alice = users.find((u) => u.userId === 1);
		expect(alice.commits.map((c) => c.subject)).toEqual(["a", "c", "e"]);
		expect(users.map((u) => u.userId)).toEqual([1, 2]);
	});

	it("skips bots and reports emails it cannot resolve", () => {
		const withStranger = [...commits, ...log([[6, "stranger@x.example", "2026-03-06", "f"]])];
		const { users, unresolved } = groupByUser(withStranger, identities);
		expect(users.flatMap((u) => u.commits.map((c) => c.subject)).sort()).toEqual(["a", "c", "d", "e"]);
		expect(unresolved).toEqual(["stranger@x.example"]);
	});

	it("keeps the login casing from a noreply email and matches cached emails case-insensitively", () => {
		const mixed = log([
			[2, "Bob@X.example", "2026-03-02", "b"],
			[1, "9+SherkeyXD@users.noreply.github.com", "2026-03-01", "a"],
		]);
		const { users, unresolved } = groupByUser(mixed, identities);
		expect(users.map((u) => [u.userId, u.handle])).toEqual([
			[9, "SherkeyXD"],
			[2, "bob"],
		]);
		expect(unresolved).toEqual([]);
	});

	it("only asks the API about emails that are not bots, noreply or cached", () => {
		const all = [...commits, ...log([[6, "stranger@x.example", "2026-03-06", "f"]])];
		expect([...emailsToResolve(all, identities)]).toEqual([["stranger@x.example", h(6)]]);
	});
});

describe("registry numbering", () => {
	const commits = log([
		[4, "carol@x.example", "2026-03-04", "carol first"],
		[3, "bob@x.example", "2026-03-03", "bob first"],
		[2, "alice@work.example", "2026-03-02", "alice again"],
		[1, "alice@work.example", "2026-03-01", "alice first"],
	]);

	it("numbers new users in first-commit order starting at max(no)+1 and keeps existing numbers", () => {
		const existing = {
			schema: 1,
			entries: [{ no: 7, userId: 1, firstHash: h(1), firstSubject: "alice first", joined: "2026-03-01" }],
		};
		const { registry } = build({ commits, registry: existing });
		expect(registry.entries.map((e) => [e.no, e.userId])).toEqual([
			[7, 1],
			[8, 2],
			[9, 3],
		]);
	});

	it("starts at 1 for an empty registry", () => {
		expect(build({ commits }).cards.map((c) => [c.no, c.handle])).toEqual([
			[1, "alice"],
			[2, "bob"],
			[3, "carol"],
		]);
	});

	it("freezes registry entries even when the first commit changes later", () => {
		const first = build({ commits });
		const rewritten = log([
			[4, "carol@x.example", "2026-03-04", "carol first"],
			[3, "bob@x.example", "2026-03-03", "bob first"],
			[2, "alice@work.example", "2026-03-02", "alice again"],
			[9, "alice@work.example", "2026-02-01", "alice rewritten first"],
		]);
		const second = build({ commits: rewritten, registry: first.registry });
		const alice = second.cards.find((c) => c.handle === "alice");
		expect(alice.firstHash).toBe(h(1));
		expect(alice.firstCommit).toBe("alice first");
		expect(alice.joined).toBe("2026-03-01");
		expect(second.registry.entries.slice(0, 3)).toEqual(first.registry.entries);
	});
});

describe("cards", () => {
	const commits = log([
		[3, "bob@x.example", "2026-03-03", "b"],
		[2, "alice@work.example", "2026-03-02", "a2"],
		[1, "alice@work.example", "2026-03-01", "a1"],
	]);

	it("follows core.json for tier, counts commits and reports since", () => {
		const { cards } = build({ commits, core: [1], sinceOf: (hash) => (hash === h(1) ? "v1.0.0" : null) });
		expect(cards.map((c) => [c.handle, c.tier, c.commits, c.since, c.joined])).toEqual([
			["alice", "core", 2, "v1.0.0", "2026-03-01"],
			["bob", "contributor", 1, null, "2026-03-03"],
		]);
	});

	it("lists recent commits newest first and at most 100", () => {
		const many = log(Array.from({ length: 130 }, (_, i) => [130 - i, "bob@x.example", "2026-03-01", `c${130 - i}`]));
		const { cards, users } = build({ commits: many });
		const recent = buildRecentCommits(cards, users).byNo[cards[0].no];
		expect(recent).toHaveLength(100);
		expect(recent[0]).toEqual({ hash: h(130), date: "2026-03-01", subject: "c130" });
	});
});

describe("seals", () => {
	const commits = log([[1, "alice@work.example", "2026-03-01", "a1"]]);
	const file = () => ({ cards: build({ commits, core: [1] }).cards });

	it("verifies untouched cards and is deterministic", () => {
		expect(verifyCards(file(), publicKey)).toEqual({ total: 1, bad: [] });
		expect(file().cards[0].seal).toBe(file().cards[0].seal);
		expect(signingPayload(file().cards[0]).split("\n")).toHaveLength(6);
	});

	it.each([
		["tier", (c) => Object.assign(c, { tier: "contributor" })],
		["no", (c) => Object.assign(c, { no: 99 })],
		["user", (c) => Object.assign(c, { userId: 2 })],
		["first", (c) => Object.assign(c, { firstHash: h(2) })],
	])("rejects a card whose %s was tampered with", (_name, tamper) => {
		const tampered = file();
		tamper(tampered.cards[0]);
		expect(verifyCards(tampered, publicKey).bad).toHaveLength(1);
	});

	it("does not sign the unsigned fields", () => {
		const changed = file();
		Object.assign(changed.cards[0], { handle: "renamed", commits: 9999, since: "v9" });
		expect(verifyCards(changed, publicKey).bad).toEqual([]);
	});
});
