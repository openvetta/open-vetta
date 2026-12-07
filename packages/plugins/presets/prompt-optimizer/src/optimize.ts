import type { ConversationMessage, PluginAiApi, PluginAiCompleteRequest } from "@vetta-org/plugin-sdk";

const SYSTEM_PROMPT = [
	"You rewrite a user's draft message to an AI coding assistant so the assistant can act on it well.",
	"Keep the user's intent, facts, names, file paths, code and any @-references exactly as given; do not invent requirements.",
	"Make it clear and specific: state the goal, the relevant context and the expected result. Use structure only when it helps.",
	"When a <conversation> excerpt is given, use it only to understand what the draft refers to and to stay consistent with it; you may name a referenced thing briefly, but do not copy or summarize the conversation.",
	"Write in the same language as the draft.",
	"Reply with the rewritten message only: no preface, no explanation, no surrounding quotes or code fence.",
].join("\n");

/**
 * 参考对话时最多带几条消息、多少字。上下文每次优化都要随请求付费，结果数为 N 时付 N 次，
 * 所以封顶：最近几轮足够看懂「上面那个方案」指什么，再往前的帮助不大。
 */
export const CONVERSATION_MESSAGE_LIMIT = 6;
const CONVERSATION_CHAR_LIMIT = 4000;
const MESSAGE_CHAR_LIMIT = 1500;

/** 过长的单条消息留头留尾：开头多是在说要做什么，结尾多是结论。 */
function clip(text: string, limit: number): string {
	if (text.length <= limit) return text;
	const head = Math.ceil(limit * 0.6);
	return `${text.slice(0, head).trimEnd()}\n…\n${text.slice(text.length - (limit - head)).trimStart()}`;
}

/**
 * 把最近的对话截成一段摘录，旧的在前。只取用户与助手的文字（工具调用的输入输出本来就不在消息文字里），
 * 从最新往回装，装满字数上限就停。没有可用的消息时返回 null。
 */
export function conversationExcerpt(messages: readonly ConversationMessage[]): string | null {
	const parts: string[] = [];
	let total = 0;
	for (let index = messages.length - 1; index >= 0 && parts.length < CONVERSATION_MESSAGE_LIMIT; index--) {
		const message = messages[index];
		if (message.role !== "user" && message.role !== "assistant") continue;
		const text = message.text.trim();
		if (text === "") continue;
		const room = Math.min(MESSAGE_CHAR_LIMIT, CONVERSATION_CHAR_LIMIT - total);
		// 剩下的地方只够塞几个字时不再截一小段进来，半句话只会误导。
		if (room < 200) break;
		const part = `[${message.role}]\n${clip(text, room)}`;
		parts.push(part);
		total += part.length;
	}
	return parts.length > 0 ? parts.reverse().join("\n\n") : null;
}

/**
 * 发给模型的一次请求。`instruction` 是用户在设置里写的优化指引或所选选项的指引，可以为空；
 * `conversation` 是 {@link conversationExcerpt} 的摘录，不参考对话时为 null。
 */
export function buildOptimizeRequest(
	draft: string,
	instruction: string,
	modelKey: string | null,
	conversation: string | null = null,
): PluginAiCompleteRequest {
	const guidance = instruction.trim();
	const prompt = [
		conversation ? `<conversation>\n${conversation}\n</conversation>` : null,
		guidance ? `Additional requirements for the rewrite:\n${guidance}` : null,
		`<draft>\n${draft}\n</draft>`,
	]
		.filter((part) => part !== null)
		.join("\n\n");
	return {
		...(modelKey ? { modelKey } : {}),
		systemPrompt: SYSTEM_PROMPT,
		prompt,
	};
}

/** 模型偶尔仍会包一层代码块或引号；只剥最外层，正文里的不动。 */
export function cleanOptimizedText(text: string): string {
	let result = text.trim();
	const fence = /^```[\w-]*\n([\s\S]*?)\n```$/.exec(result);
	if (fence) result = fence[1].trim();
	const quoted = /^(["“「])([\s\S]*)(["”」])$/.exec(result);
	if (quoted) result = quoted[2].trim();
	return result;
}

export interface OptimizeRun {
	readonly ai: PluginAiApi;
	readonly draft: string;
	readonly instruction: string;
	/** 对话摘录；不参考对话时为 null。 */
	readonly conversation: string | null;
	readonly modelKey: string | null;
	readonly count: number;
	readonly signal: AbortSignal;
	/** 第 `index` 个候选有了新文字（流式），`text` 是到目前为止的全文。 */
	readonly onText: (index: number, text: string) => void;
}

export type CandidateOutcome = { readonly ok: true; readonly text: string } | { readonly ok: false; readonly error: unknown };

/**
 * 并行生成 `count` 个候选。每个候选各自成败：一个失败不拖垮其它的，结果按顺序返回。
 * 被取消时整体以 AbortError 拒绝。
 */
export async function runOptimize(run: OptimizeRun): Promise<CandidateOutcome[]> {
	const request = buildOptimizeRequest(run.draft, run.instruction, run.modelKey, run.conversation);
	const outcomes = await Promise.all(
		Array.from({ length: run.count }, async (_, index): Promise<CandidateOutcome> => {
			try {
				const result = await run.ai.stream(
					// 多个候选要彼此不同，温度放开一点；单个结果求稳。
					{ ...request, temperature: run.count > 1 ? 0.9 : 0.4 },
					{ signal: run.signal, onTextDelta: ({ text }) => run.onText(index, text) },
				);
				const text = cleanOptimizedText(result.text);
				return text ? { ok: true, text } : { ok: false, error: new Error("empty result") };
			} catch (error) {
				return { ok: false, error };
			}
		}),
	);
	if (run.signal.aborted) throw new DOMException("Optimization cancelled", "AbortError");
	return outcomes;
}
