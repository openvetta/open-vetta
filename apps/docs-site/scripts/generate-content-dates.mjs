// Writes lib/seo/content-dates.generated.json: the last Git commit date of every documentation file.
// Hosted builds have no Git history, so sitemap lastmod and page dateModified read this manifest instead.
// Run `bun run dates` after editing content/docs, then commit the result.
import { execFileSync } from "node:child_process";
import { readdirSync, writeFileSync } from "node:fs";
import { dirname, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

const appRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const contentRoot = resolve(appRoot, "content/docs");
const outputPath = resolve(appRoot, "lib/seo/content-dates.generated.json");

function listContentFiles(directory) {
	return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
		const path = resolve(directory, entry.name);
		if (entry.isDirectory()) return listContentFiles(path);
		return /\.mdx?$/u.test(entry.name) ? [path] : [];
	});
}

function git(args) {
	return execFileSync("git", args, { cwd: appRoot, encoding: "utf8" }).trimEnd();
}

const repoRoot = git(["rev-parse", "--show-toplevel"]);

if (git(["rev-parse", "--is-shallow-repository"]) !== "false") {
	console.error("Refusing to generate content dates from a shallow clone: every file would get the checkout date.");
	process.exit(1);
}

// Git only knows the previous commit of a file that is being edited, so uncommitted changes count as modified now.
const uncommitted = new Set(
	git(["status", "--porcelain", "-z", "--no-renames", "--untracked-files=all", "--", contentRoot])
		.split("\0")
		.filter(Boolean)
		.map((entry) => resolve(repoRoot, entry.slice(3))),
);
const now = new Date().toISOString();

const dates = {};
for (const file of listContentFiles(contentRoot).sort()) {
	const iso = git(["log", "-1", "--format=%cI", "--", file]);
	dates[relative(contentRoot, file).split(sep).join("/")] = uncommitted.has(file) || !iso ? now : iso;
}

writeFileSync(outputPath, `${JSON.stringify(dates, null, "\t")}\n`);
console.log(`Wrote ${Object.keys(dates).length} dates to ${relative(appRoot, outputPath)}`);
