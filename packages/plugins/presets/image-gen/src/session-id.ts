const CONVERSATION_FILE_SUFFIX = ".conversation.jsonl";
const UUID_RE = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;

function decodeBase64Url(encoded: string): string | undefined {
	try {
		const binary = atob(encoded.replaceAll("-", "+").replaceAll("_", "/"));
		return new TextDecoder("utf-8", { fatal: true }).decode(Uint8Array.from(binary, (char) => char.charCodeAt(0)));
	} catch {
		return undefined;
	}
}

/**
 * 从会话文件路径取会话 id，与生图记录里的 sessionId 对应。
 * 现行文件名是 `<base64url(id)>.conversation.jsonl`；旧会话是 `<时间戳>_<UUID>.jsonl`。
 */
export function sessionIdFromPath(sessionPath: string | null): string | undefined {
	const fileName = sessionPath?.split(/[\\/]/).pop();
	if (!fileName) return undefined;
	if (fileName.endsWith(CONVERSATION_FILE_SUFFIX)) {
		return decodeBase64Url(fileName.slice(0, -CONVERSATION_FILE_SUFFIX.length)) || undefined;
	}
	return fileName.match(UUID_RE)?.[0];
}
