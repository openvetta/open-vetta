import type { PluginAiApi, PluginAiCompleteRequest } from "@vetta-org/plugin-sdk";

const SYSTEM_PROMPT = [
	"You rewrite a user's draft message to an AI coding assistant so the assistant can act on it well.",
	"Keep the user's intent, facts, names, file paths, code and any @-references exactly as given; do not invent requirements.",
	"Make it clear and specific: state the goal, the relevant context and the expected result. Use structure only when it helps.",
	"Write in the same language as the draft.",
	"Reply with the rewritten message only: no preface, no explanation, no surrounding quotes or code fence.",
].join("\n");

/** 发给模型的一次请求。`instruction` 是用户在设置里写的优化指引或所选选项的指引，可以为空。 */
export function buildOptimizeRequest(draft: string, instruction: string, modelKey: string | null): PluginAiCompleteRequest {
	const guidance = instruction.trim();
	const prompt = guidance
		? `Additional requirements for the rewrite:\n${guidance}\n\n<draft>\n${draft}\n</draft>`
		: `<draft>\n${draft}\n</draft>`;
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
	const request = buildOptimizeRequest(run.draft, run.instruction, run.modelKey);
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
