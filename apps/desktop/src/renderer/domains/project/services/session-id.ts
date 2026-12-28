import type { SessionInfo } from "@shared/store/atoms";

const CONVERSATION_FILE_SUFFIX = ".conversation.jsonl";

/**
 * 会话的真实 ID。会话文件名就是 base64url 编码的会话 ID，优先从它取：侧栏条目的 `id` 不总是会话 ID，
 * 批量任务的条目放的是任务 ID。「对话」的运行目录名也是 UUID，但那是工作目录，与会话 ID 无关。
 * 旧格式的会话文件不这样命名，沿用条目的 `id`。
 */
export function resolveSessionId(session: Pick<SessionInfo, "id" | "path">): string {
	const fileName = session.path.split(/[\\/]/).pop() ?? "";
	if (!fileName.endsWith(CONVERSATION_FILE_SUFFIX)) return session.id;
	const encoded = fileName.slice(0, -CONVERSATION_FILE_SUFFIX.length);
	try {
		const binary = atob(encoded.replace(/-/g, "+").replace(/_/g, "/"));
		const bytes = Uint8Array.from(binary, (char) => char.charCodeAt(0));
		return new TextDecoder("utf-8", { fatal: true }).decode(bytes) || session.id;
	} catch {
		return session.id;
	}
}
