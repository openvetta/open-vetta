import type { CodingAgentToolInterceptor } from "../../interception/tool/contracts.js";
import { evaluatePlanModeToolCall, type ReadOnlyToolProfile } from "./plan-mode-tool-policy.js";

/**
 * 只读 profile 的执行闸门。工具面闸门让写工具不出现在 schema 里；这里兜住 schema 无法表达的部分
 * （命令内容、子 Agent 类型），并在工具面因任何原因漏出写工具时仍然拒绝执行。
 *
 * `isActive` 在每次调用时读取：传入 Turn 绑定就按准入时的状态裁决，传入实时状态则同一回合立即生效。
 */
export function createReadOnlyToolInterceptor(
	profile: ReadOnlyToolProfile,
	isActive: () => boolean,
): CodingAgentToolInterceptor {
	return {
		async before({ tool, input }) {
			if (!isActive()) return undefined;
			const verdict = evaluatePlanModeToolCall(tool.name, input, profile);
			return verdict.allowed ? undefined : { block: { reason: verdict.reason } };
		},
	};
}
