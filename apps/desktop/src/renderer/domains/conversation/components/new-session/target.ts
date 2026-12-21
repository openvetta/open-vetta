/** 新会话选中的智能体：`agent:<档案 id>`；未选即普通对话。 */
export type NewSessionTargetKey = string & { readonly __newSessionTargetKey: unique symbol };

export function agentTargetKey(agentProfileId: string): NewSessionTargetKey {
	return `agent:${agentProfileId}` as NewSessionTargetKey;
}

export function parseAgentTargetKey(value: string | null | undefined): string | null {
	if (!value?.startsWith("agent:")) return null;
	const id = value.slice("agent:".length).trim();
	return id.length > 0 ? id : null;
}

/**
 * URL 里的 `target`：只认智能体，其余一律当作普通对话。
 * 已退役的 `team:` 旧链接因此落回普通对话，而不是选中一个不存在的对象。
 */
export function parseNewSessionTarget(value: string | null | undefined): NewSessionTargetKey | null {
	const agentId = parseAgentTargetKey(value);
	return agentId ? agentTargetKey(agentId) : null;
}

export interface NewSessionTargetOption {
	readonly targetKey: NewSessionTargetKey;
	readonly title: string;
	readonly subtitle?: string;
	readonly avatarUrls?: readonly string[];
	readonly selected: boolean;
	readonly disabled?: boolean;
}

export function filterTargetOptions(
	options: readonly NewSessionTargetOption[],
	query: string,
): readonly NewSessionTargetOption[] {
	const normalized = query.trim().toLocaleLowerCase();
	if (!normalized) return options;
	return options.filter((option) =>
		`${option.title} ${option.subtitle ?? ""}`.toLocaleLowerCase().includes(normalized),
	);
}
