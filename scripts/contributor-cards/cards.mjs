// Contributor cards: pure logic (no I/O). generate.mjs does the git, network and file work.
// Data contract: see README.md in this folder.
import { createPublicKey, sign, verify } from "node:crypto";

export const ISSUER_ID = 94226447;
export const PAYLOAD_VERSION = "open-vetta/contributor-card/v3";
/** Raw 32-byte Ed25519 public key. The site keeps the same constant to verify seals. */
export const CARD_PUBLIC_KEY_HEX = "0b7a7075297c813c92e892e042c9b7703579887ae002abde7f6691a92e0b9715";
export const MAX_RECENT_COMMITS = 100;

/**
 * @typedef {{ hash: string, email: string, date: string, subject: string }} Commit  date is YYYY-MM-DD (author date)
 * @typedef {{ id: number, login: string }} Identity
 * @typedef {{ no: number, userId: number, firstHash: string, firstSubject: string, joined: string }} RegistryEntry
 * @typedef {{ schema: 1, entries: RegistryEntry[] }} Registry
 * @typedef {{ schema: 1, emails: Record<string, Identity> }} Identities
 * @typedef {"core" | "contributor"} Tier
 * @typedef {{ userId: number, handle: string, commits: Commit[] }} UserHistory  commits are oldest first
 * @typedef {{ no: number, handle: string, userId: number, tier: Tier, joined: string, since: string | null,
 *   commits: number, firstCommit: string, firstHash: string, seal: string }} Card
 * @typedef {{ hash: string, date: string, subject: string }} RecentCommit
 */

/** Format string for `git log`; keep in sync with parseGitLog. */
export const GIT_LOG_FORMAT = "%H%x1f%ae%x1f%ad%x1f%s";

/**
 * @param {string} text output of `git log --format=GIT_LOG_FORMAT --date=short` (newest first)
 * @returns {Commit[]} same order as the input
 */
export function parseGitLog(text) {
	return text
		.split("\n")
		.filter((line) => line.length > 0)
		.map((line) => {
			const [hash, email, date, ...subject] = line.split("\x1f");
			return { hash, email, date, subject: subject.join("\x1f") };
		});
}

/** Identity cache key: emails are case-insensitive, noreply logins are not (so Commit.email stays as written). */
export const cacheKey = (/** @type {string} */ email) => email.toLowerCase();

/** @param {string} email */
export function isBotEmail(email) {
	return /\[bot\]@users\.noreply\.github\.com$/i.test(email);
}

/**
 * `ID+login@users.noreply.github.com` carries the GitHub identity itself.
 * @param {string} email
 * @returns {Identity | null}
 */
export function parseNoreplyEmail(email) {
	const m = /^(\d+)\+([^@+]+)@users\.noreply\.github\.com$/i.exec(email);
	return m ? { id: Number(m[1]), login: m[2] } : null;
}

/**
 * Emails that need a GitHub API lookup: not a bot, not a parsable noreply, not cached yet.
 * @param {Commit[]} commits
 * @param {Identities} identities
 * @returns {Map<string, string>} email -> hash of its newest commit (the one to ask the API about)
 */
export function emailsToResolve(commits, identities) {
	/** @type {Map<string, string>} */
	const out = new Map();
	for (const c of commits) {
		if (
			out.has(cacheKey(c.email)) ||
			isBotEmail(c.email) ||
			parseNoreplyEmail(c.email) ||
			identities.emails[cacheKey(c.email)]
		)
			continue;
		out.set(cacheKey(c.email), c.hash);
	}
	return out;
}

/**
 * Group commits by GitHub user id. Bots and unresolvable emails are skipped.
 * @param {Commit[]} commits newest first
 * @param {Identities} identities cache of API-resolved emails
 * @returns {{ users: UserHistory[], unresolved: string[] }} users ordered by their first commit
 */
export function groupByUser(commits, identities) {
	/** @type {Map<number, UserHistory>} */
	const byId = new Map();
	const unresolved = new Set();
	// Oldest first, so Map insertion order is first-commit order and the handle ends as the newest login.
	for (const c of [...commits].reverse()) {
		if (isBotEmail(c.email)) continue;
		const identity = parseNoreplyEmail(c.email) ?? identities.emails[cacheKey(c.email)];
		if (!identity) {
			unresolved.add(cacheKey(c.email));
			continue;
		}
		const user = byId.get(identity.id) ?? { userId: identity.id, handle: identity.login, commits: [] };
		user.handle = identity.login;
		user.commits.push(c);
		byId.set(identity.id, user);
	}
	return { users: [...byId.values()], unresolved: [...unresolved].sort() };
}

/**
 * Append-only numbering: existing entries are kept as they are, new users get max(no)+1 in first-commit order.
 * @param {Registry} registry
 * @param {UserHistory[]} users ordered by first commit
 * @returns {Registry}
 */
export function extendRegistry(registry, users) {
	const known = new Set(registry.entries.map((e) => e.userId));
	let next = registry.entries.reduce((max, e) => Math.max(max, e.no), 0) + 1;
	const added = users
		.filter((u) => !known.has(u.userId))
		.map((u) => {
			const first = u.commits[0];
			return {
				no: next++,
				userId: u.userId,
				firstHash: first.hash,
				firstSubject: first.subject,
				joined: first.date,
			};
		});
	return { schema: 1, entries: [...registry.entries, ...added] };
}

/** @param {{ userId: number, no: number, tier: Tier, firstHash: string }} card */
export function signingPayload(card) {
	return [
		PAYLOAD_VERSION,
		`issuer=${ISSUER_ID}`,
		`user=${card.userId}`,
		`no=${card.no}`,
		`tier=${card.tier}`,
		`first=${card.firstHash}`,
	].join("\n");
}

/** @param {import("node:crypto").KeyObject} privateKey */
export function signCard(privateKey, card) {
	return sign(null, Buffer.from(signingPayload(card)), privateKey).toString("hex");
}

/** @param {import("node:crypto").KeyObject} publicKey */
export function verifyCard(publicKey, card) {
	if (!/^[0-9a-f]{128}$/.test(card.seal ?? "")) return false;
	return verify(null, Buffer.from(signingPayload(card)), publicKey, Buffer.from(card.seal, "hex"));
}

/** @param {string} [hex] raw 32-byte Ed25519 public key */
export function publicKeyFromHex(hex = CARD_PUBLIC_KEY_HEX) {
	const spkiPrefix = Buffer.from("302a300506032b6570032100", "hex");
	return createPublicKey({ key: Buffer.concat([spkiPrefix, Buffer.from(hex, "hex")]), format: "der", type: "spki" });
}

/**
 * Cards for every user in the current history. Signed fields come from the registry (frozen) and tier from core ids.
 * @param {{ registry: Registry, users: UserHistory[], coreIds: ReadonlySet<number>,
 *   sinceOf: (hash: string) => string | null, privateKey: import("node:crypto").KeyObject }} input
 * @returns {Card[]} sorted by no
 */
export function buildCards({ registry, users, coreIds, sinceOf, privateKey }) {
	const entryByUser = new Map(registry.entries.map((e) => [e.userId, e]));
	return users
		.map((u) => {
			const entry = entryByUser.get(u.userId);
			if (!entry) throw new Error(`user ${u.userId} (${u.handle}) is missing from the registry`);
			const tier = /** @type {Tier} */ (coreIds.has(u.userId) ? "core" : "contributor");
			const signed = { userId: u.userId, no: entry.no, tier, firstHash: entry.firstHash };
			return {
				no: entry.no,
				handle: u.handle,
				userId: u.userId,
				tier,
				joined: entry.joined,
				since: sinceOf(entry.firstHash),
				commits: u.commits.length,
				firstCommit: entry.firstSubject,
				firstHash: entry.firstHash,
				seal: signCard(privateKey, signed),
			};
		})
		.sort((a, b) => a.no - b.no);
}

/**
 * @param {Card[]} cards
 * @param {UserHistory[]} users
 * @returns {{ schema: 1, byNo: Record<string, RecentCommit[]> }}
 */
export function buildRecentCommits(cards, users) {
	const byUser = new Map(users.map((u) => [u.userId, u]));
	/** @type {Record<string, RecentCommit[]>} */
	const byNo = {};
	for (const card of cards) {
		const all = byUser.get(card.userId)?.commits ?? [];
		byNo[card.no] = all
			.slice(-MAX_RECENT_COMMITS)
			.reverse()
			.map(({ hash, date, subject }) => ({ hash, date, subject }));
	}
	return { schema: 1, byNo };
}

/**
 * @param {{ cards: Card[] }} cardsFile
 * @param {import("node:crypto").KeyObject} publicKey
 * @returns {{ total: number, bad: Card[] }}
 */
export function verifyCards(cardsFile, publicKey) {
	const bad = cardsFile.cards.filter((c) => !verifyCard(publicKey, c));
	return { total: cardsFile.cards.length, bad };
}
