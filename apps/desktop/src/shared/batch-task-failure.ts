/**
 * 批量任务失败原因的结构化形式。随 task-states.json 落盘，显示时才按当前语言取文案。
 * 只收应用自己产生的原因；模型或系统抛出的原始报错没有对应的 code，只存在 `error` 文本里。
 */
export type BatchTaskFailure =
	| { code: "timeout"; params: { minutes: number } }
	| { code: "artifact-missing"; params: { files: string } }
	| { code: "abnormal-exit" }
	| { code: "resume-missing-session"; params: { taskId: string } };

/** `main` 命名空间下的文案 key，主进程与渲染进程共用。 */
const FAILURE_MESSAGE_KEYS = {
	timeout: "batchTask.taskTimeout",
	"artifact-missing": "batchTask.artifactMissing",
	"abnormal-exit": "batchTask.abnormalExit",
	"resume-missing-session": "batchTask.resumeMissingSession",
} as const satisfies Record<BatchTaskFailure["code"], string>;

export type BatchTaskFailureMessageKey = (typeof FAILURE_MESSAGE_KEYS)[BatchTaskFailure["code"]];

/**
 * 取失败原因在当前语言下的文案。没有结构化原因（旧数据、原始报错），
 * 或 code 来自更新的版本而本版本不认识时，原样返回落盘的 `error` 文本。
 */
export function resolveBatchTaskError(
	state: { error?: string; failure?: BatchTaskFailure },
	translate: (key: BatchTaskFailureMessageKey, params: Record<string, string | number>) => string,
): string | undefined {
	const { failure } = state;
	if (!failure || !Object.hasOwn(FAILURE_MESSAGE_KEYS, failure.code)) return state.error;
	return translate(FAILURE_MESSAGE_KEYS[failure.code], "params" in failure ? failure.params : {});
}
