import { describe, expect, it } from "vitest";
import { copyOfCommand } from "../../../src/composition/swarm/verifier-commands.js";

const copies = [
	{ worker: "alpha", cwd: "/copies/alpha" },
	{ worker: "beta", cwd: "/copies/beta" },
];

describe("the copy a verifier's command runs in", () => {
	it("is read from a leading cd into a copy, quoted or relative", () => {
		expect(copyOfCommand("cd /copies/alpha && npm test", "/work", copies)?.worker).toBe("alpha");
		expect(copyOfCommand('cd "/copies/beta/src" && make check', "/work", copies)?.worker).toBe("beta");
		expect(copyOfCommand("cd ../copies/alpha && ls", "/work", copies)?.worker).toBe("alpha");
		// The shell receives its prefix lines first.
		expect(
			copyOfCommand("set -e\ncd /copies/alpha && npm test", "/work", copies, { afterPrefix: true })?.worker,
		).toBe("alpha");
	});

	it("is none when the command stays out of every copy or only passes through one", () => {
		expect(copyOfCommand("npm test", "/work", copies)).toBeUndefined();
		expect(copyOfCommand("cd /work && npm test", "/work", copies)).toBeUndefined();
		expect(copyOfCommand("cd /copies/alpha/../.. && rm -rf work", "/work", copies)).toBeUndefined();
		expect(copyOfCommand("cd /copies/alphabet && npm test", "/work", copies)).toBeUndefined();
		expect(copyOfCommand("cd /copies/alpha; npm test", "/work", copies)).toBeUndefined();
		expect(copyOfCommand("echo x && cd /copies/alpha && npm test", "/work", copies)).toBeUndefined();
		// A line before the cd would run outside the copy.
		expect(copyOfCommand("rm -rf src\ncd /copies/alpha && ls", "/work", copies)).toBeUndefined();
	});
});
