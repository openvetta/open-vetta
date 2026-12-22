declare const memberNameBrand: unique symbol;

/** A worker's name on the board, unique within one swarm including retired workers. */
export type MemberName = string & { readonly [memberNameBrand]: true };

/** Names a worker can never take: the board uses them for the coordinator, everyone, and the user. */
export const RESERVED_MEMBER_NAMES = ["coordinator", "all", "user"] as const;

const MEMBER_NAME_PATTERN = /^[a-z][a-z0-9_-]{0,31}$/;

export type MemberNameError = "invalid" | "reserved";

export type ParsedMemberName =
	| { readonly ok: true; readonly name: MemberName }
	| { readonly ok: false; readonly error: MemberNameError };

/** Accepts `frontend` or `@frontend`. */
export function parseMemberName(raw: string): ParsedMemberName {
	const name = raw.startsWith("@") ? raw.slice(1) : raw;
	if ((RESERVED_MEMBER_NAMES as readonly string[]).includes(name)) return { ok: false, error: "reserved" };
	if (!MEMBER_NAME_PATTERN.test(name)) return { ok: false, error: "invalid" };
	return { ok: true, name: name as MemberName };
}

/** Anyone who runs turns in a swarm: the coordinator or a worker. */
export type Participant = MemberName | "coordinator";

/** What a member may address on the board. */
export type Recipient = Participant | "all";

/** Who a piece of work answers to. The user asks by messaging a worker directly. */
export type Asker = Participant | "user";

export type ParsedRecipient =
	| { readonly ok: true; readonly recipient: Recipient }
	| { readonly ok: false; readonly error: "invalid" };

export function parseRecipient(raw: string): ParsedRecipient {
	const name = raw.startsWith("@") ? raw.slice(1) : raw;
	if (name === "coordinator" || name === "all") return { ok: true, recipient: name };
	const parsed = parseMemberName(name);
	return parsed.ok ? { ok: true, recipient: parsed.name } : { ok: false, error: "invalid" };
}
