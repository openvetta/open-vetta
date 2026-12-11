/** Vetta 的 GitHub 仓库首页：「点 Star」的各处入口都打开这里。 */
export const VETTA_GITHUB_URL = "https://github.com/openvetta/open-vetta";

export function openVettaGithub(): void {
	void window.vetta.shell.openExternal(VETTA_GITHUB_URL);
}
