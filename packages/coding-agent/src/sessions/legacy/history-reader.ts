import type { HistoryEntry, RuntimeSessionFileHistoryReader } from "@vetta/runtime-core";
import { branchFromFileEntries, entriesToHistory } from "../projection/session-history.js";
import { parseCodingAgentLegacySessionDocument } from "./document.js";
import { isLegacySessionHeader } from "./header-reader.js";
import type { LegacySessionFileHost } from "./host-contracts.js";

/** 将旧 Coding Agent JSONL 直接投影为 Runtime History；不创建 AgentSession。 */
export class LegacyRuntimeSessionFileHistoryReader implements RuntimeSessionFileHistoryReader {
	constructor(private readonly host: LegacySessionFileHost) {}

	async canRead(sessionPath: string): Promise<boolean> {
		try {
			return isLegacySessionHeader(await this.host.readFirstLine(sessionPath));
		} catch {
			return false;
		}
	}

	/** 旧格式文件不再增长，只在打开时读一次，沿用宿主的同步整读。 */
	async read(sessionPath: string): Promise<{ history: HistoryEntry[] }> {
		const document = parseCodingAgentLegacySessionDocument(this.host.readText(sessionPath));
		const branch = branchFromFileEntries([document.header, ...document.entries]);
		return { history: entriesToHistory(branch, { allEntries: [...document.entries] }) };
	}
}
