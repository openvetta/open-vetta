#!/usr/bin/env node
// Regenerates contributor cards from git history and signs them. See README.md.
//
//   node generate.mjs --data-dir <dir> [--ref origin/main] [--repo openvetta/open-vetta]
//   node generate.mjs --verify <dir>
import { createPrivateKey } from "node:crypto";
import { execFileSync } from "node:child_process";
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import {
	buildCards,
	buildRecentCommits,
	emailsToResolve,
	extendRegistry,
	GIT_LOG_FORMAT,
	groupByUser,
	parseGitLog,
	publicKeyFromHex,
	verifyCards,
} from "./cards.mjs";

const here = dirname(fileURLToPath(import.meta.url));

/** @param {string[]} args */
const git = (args) => execFileSync("git", args, { encoding: "utf8", maxBuffer: 256 * 1024 * 1024 });

/** @template T @param {string} file @param {T} fallback @returns {T} */
function readJson(file, fallback) {
	return existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : fallback;
}

/** @param {string} file @param {unknown} value @returns {boolean} whether the file content changed */
function writeJson(file, value) {
	const text = `${JSON.stringify(value, null, 2)}\n`;
	if (existsSync(file) && readFileSync(file, "utf8") === text) return false;
	writeFileSync(file, text);
	return true;
}

/**
 * Ask GitHub who authored a commit. Bots and commits GitHub cannot map to an account resolve to null.
 * Transient failures throw so a run never publishes a wall with people missing.
 * @param {string} repo
 * @param {string} hash
 * @returns {Promise<{ id: number, login: string } | null>}
 */
async function lookupAuthor(repo, hash) {
	const headers = { accept: "application/vnd.github+json", "user-agent": "open-vetta-contributor-cards" };
	if (process.env.GITHUB_TOKEN) headers.authorization = `Bearer ${process.env.GITHUB_TOKEN}`;
	const res = await fetch(`https://api.github.com/repos/${repo}/commits/${hash}`, { headers });
	if (res.status === 404 || res.status === 422) return null;
	if (!res.ok) throw new Error(`GitHub API ${res.status} for commit ${hash}: ${(await res.text()).slice(0, 200)}`);
	const { author } = await res.json();
	return author && author.type !== "Bot" ? { id: author.id, login: author.login } : null;
}

/** Earliest `v*` tag (by creatordate) that contains the commit, or null when unreleased. */
function earliestTag(hash) {
	const [first] = git(["tag", "--list", "v*", "--contains", hash, "--sort=creatordate"]).split("\n");
	return first || null;
}

function loadPrivateKey() {
	const pem = process.env.CARD_SIGNING_KEY;
	if (!pem) throw new Error("CARD_SIGNING_KEY is not set (PKCS#8 PEM of the Ed25519 signing key, env only)");
	return createPrivateKey(pem);
}

/** @param {string[]} emails */
function reportUnresolved(emails) {
	if (emails.length === 0) return;
	const lines = ["Unresolved author emails (skipped, not cached):", ...emails.map((e) => `- ${e}`)];
	console.log(lines.join("\n"));
	if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${lines.join("\n")}\n`);
}

async function generate({ dataDir, ref, repo }) {
	const privateKey = loadPrivateKey();
	mkdirSync(dataDir, { recursive: true });
	const file = (name) => join(dataDir, name);
	const registry = readJson(file("registry.json"), { schema: 1, entries: [] });
	const identities = readJson(file("identities.json"), { schema: 1, emails: {} });
	const coreIds = new Set(readJson(join(here, "core.json"), []));

	const head = git(["rev-parse", ref]).trim();
	const commits = parseGitLog(git(["log", head, `--format=${GIT_LOG_FORMAT}`, "--date=short"]));

	for (const [email, hash] of emailsToResolve(commits, identities)) {
		const identity = await lookupAuthor(repo, hash);
		if (identity) identities.emails[email] = identity;
	}
	identities.emails = Object.fromEntries(Object.entries(identities.emails).sort(([a], [b]) => a.localeCompare(b)));

	const { users, unresolved } = groupByUser(commits, identities);
	const nextRegistry = extendRegistry(registry, users);
	const cards = buildCards({ registry: nextRegistry, users, coreIds, sinceOf: earliestTag, privateKey });

	// generatedAt only moves when the content does, so an idle run publishes nothing.
	const previous = readJson(file("cards.json"), null);
	const unchanged =
		previous &&
		JSON.stringify({ ...previous, generatedAt: undefined }) === JSON.stringify({ schema: 1, head, cards });
	const generatedAt = unchanged ? previous.generatedAt : new Date().toISOString().replace(/\.\d+Z$/, "Z");

	writeJson(file("registry.json"), nextRegistry);
	writeJson(file("identities.json"), identities);
	writeJson(file("cards.json"), { schema: 1, generatedAt, head, cards });
	writeJson(file("commits.json"), buildRecentCommits(cards, users));

	const added = nextRegistry.entries.length - registry.entries.length;
	console.log(`${cards.length} cards (${added} new) from ${head}`);
	reportUnresolved(unresolved);
}

function verifyDir(dir) {
	const { total, bad } = verifyCards(readJson(join(dir, "cards.json"), { cards: [] }), publicKeyFromHex());
	for (const c of bad) console.error(`MISMATCH No.${c.no} ${c.handle}`);
	console.log(`${total - bad.length}/${total} seals valid`);
	return bad.length === 0 && total > 0 ? 0 : 1;
}

const { values } = parseArgs({
	options: {
		"data-dir": { type: "string" },
		ref: { type: "string", default: "origin/main" },
		repo: { type: "string", default: "openvetta/open-vetta" },
		verify: { type: "string" },
	},
});

try {
	if (values.verify) process.exit(verifyDir(values.verify));
	if (!values["data-dir"])
		throw new Error("usage: generate.mjs --data-dir <dir> [--ref origin/main] [--repo owner/name] | --verify <dir>");
	await generate({ dataDir: values["data-dir"], ref: values.ref, repo: values.repo });
} catch (error) {
	console.error(error instanceof Error ? error.message : String(error));
	process.exit(1);
}
