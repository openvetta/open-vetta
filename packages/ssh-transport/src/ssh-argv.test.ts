import { homedir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { buildPortForwardArgv, buildSshArgv } from "./ssh-argv.js";

const host = { id: "h1", label: "box", target: "box", source: "manual" as const };

function identityArgument(argv: string[]): string {
	const index = argv.indexOf("-i");
	return argv[index + 1];
}

describe("ssh argv 私钥路径", () => {
	it("`~` 与 %USERPROFILE% 在建连前展开，不把记号原样交给 ssh", () => {
		const fromTilde = identityArgument(
			buildSshArgv({ ...host, identityFile: "~/.ssh/id_ed25519" }, { requestTty: false }),
		);
		expect(fromTilde).toBe(join(homedir(), ".ssh", "id_ed25519"));

		const fromProfile = identityArgument(
			buildSshArgv({ ...host, identityFile: "%USERPROFILE%/.ssh/id_rsa" }, { requestTty: false }),
		);
		expect(fromProfile).toBe(join(homedir(), ".ssh", "id_rsa"));
	});

	it("带引号的存量写法也按同一层剥离，路径里其余字符不变", () => {
		const value = identityArgument(
			buildSshArgv({ ...host, identityFile: '"C:\\Users\\me\\.ssh\\my key.pem"' }, { requestTty: false }),
		);
		expect(value).toBe("C:\\Users\\me\\.ssh\\my key.pem");
	});

	it("嵌套引号只剥一层，与检查侧结果一致", () => {
		const value = identityArgument(buildSshArgv({ ...host, identityFile: `"'x'"` }, { requestTty: false }));
		expect(value).toBe("'x'");
	});

	it("端口转发控制命令与主连接共用同一份私钥路径展开规则", () => {
		const argv = buildPortForwardArgv(
			{ ...host, identityFile: '"%USERPROFILE%/.ssh/id_ed25519"' },
			{ controlPath: "/tmp/ctrl" },
			{ localPort: 3000, remotePort: 3000 },
		);
		expect(identityArgument(argv)).toBe(join(homedir(), ".ssh", "id_ed25519"));
	});

	it("没有私钥或只有空引号时不传 -i，交给 ssh-agent 与默认身份", () => {
		expect(buildSshArgv(host, { requestTty: false }).includes("-i")).toBe(false);
		expect(buildSshArgv({ ...host, identityFile: '""' }, { requestTty: false }).includes("-i")).toBe(false);
		expect(
			buildPortForwardArgv(
				{ ...host, identityFile: "''" },
				{ controlPath: "/tmp/ctrl" },
				{ localPort: 3000, remotePort: 3000 },
			).includes("-i"),
		).toBe(false);
	});
});
