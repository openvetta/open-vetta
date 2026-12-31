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
	return execFileSync("git", args, { cwd: appRoot, encoding: "utf8" }).trim();
}

if (git(["rev-parse", "--is-shallow-repository"]) !== "false") {
	console.error("Refusing to generate content dates from a shallow clone: every file would get the checkout date.");
	process.exit(1);
}

const dates = {};
for (const file of listContentFiles(contentRoot).sort()) {
	const iso = git(["log", "-1", "--format=%cI", "--", file]);
	// A file without history is new and not committed yet, so it was last modified now.
	dates[relative(contentRoot, file).split(sep).join("/")] = iso || new Date().toISOString();
}

writeFileSync(outputPath, `${JSON.stringify(dates, null, "\t")}\n`);
console.log(`Wrote ${Object.keys(dates).length} dates to ${relative(appRoot, outputPath)}`);
