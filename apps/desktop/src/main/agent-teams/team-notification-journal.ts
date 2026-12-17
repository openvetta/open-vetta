import { isTeamWorkItem, type TeamSessionDocument, type TeamWorkItem } from "@vetta/agent-team";
import type { ConversationDocument } from "@vetta/runtime-core";
import type { SessionContextRecord } from "@vetta/runtime-core/kernel";
import { type DurableNotice, type NoticeLogPort, NotificationJournal } from "@vetta/runtime-swarm";
import type { TeamCollaborationStore } from "./team-collaboration-store.js";
import { createTeamTaskCompletionNotification } from "./team-task-notification.js";

const NOTIFICATION_TYPE = "agent-team.task-notification.v1";
const STOP_TYPE = "agent-team.recovery-stop.v1";

/** Team's notices and stop flag live as custom entries of the coordination conversation. */
function teamNoticeLog(store: TeamCollaborationStore): NoticeLogPort<TeamSessionDocument, TeamWorkItem> {
	return {
		*read(session) {
			for (const entry of store.readDocument(session).entries) {
				if (entry.type !== "custom") continue;
				if (entry.customType === STOP_TYPE && typeof entry.data === "boolean") {
					yield { kind: "stop", stopped: entry.data };
					continue;
				}
				if (entry.customType !== NOTIFICATION_TYPE) continue;
				const data = entry.data;
				if (
					typeof data !== "object" ||
					data === null ||
					!("id" in data) ||
					typeof data.id !== "string" ||
					!("workItem" in data) ||
					!isTeamWorkItem(data.workItem) ||
					!("cancelled" in data) ||
					typeof data.cancelled !== "boolean"
				)
					continue;
				yield { kind: "notice", notice: { id: data.id, subject: data.workItem, cancelled: data.cancelled } };
			}
		},
		append: (session, entry) =>
			entry.kind === "stop"
				? store.append(session, STOP_TYPE, entry.stopped)
				: store.append(session, NOTIFICATION_TYPE, {
						id: entry.notice.id,
						workItem: entry.notice.subject,
						cancelled: entry.notice.cancelled,
					}),
	};
}

/** The receiving work item's notificationIds are the durable admission receipt. */
export class TeamNotificationJournal {
	private readonly journal: NotificationJournal<TeamSessionDocument, TeamWorkItem>;

	constructor(private readonly store: TeamCollaborationStore) {
		this.journal = new NotificationJournal({
			log: teamNoticeLog(store),
			recipientOf: (item) => item.createdByParticipantId,
			receipts: (session) => {
				const { workItems } = store.read(session);
				return {
					received: new Set(workItems.flatMap((item) => item.notificationIds ?? [])),
					isCurrent: (notified) =>
						workItems.find((item) => item.id === notified.id)?.revision === notified.revision,
				};
			},
		});
	}

	isStopped(session: TeamSessionDocument): boolean {
		return this.journal.isStopped(session);
	}

	stop(session: TeamSessionDocument): Promise<void> {
		return this.journal.stop(session);
	}

	/**
	 * A new user turn must not resurrect notices from before the stop, including
	 * a task that settled just before its pending record could be persisted.
	 */
	resume(session: TeamSessionDocument, signal?: AbortSignal): Promise<void> {
		return this.journal.resume(
			session,
			() => this.store.read(session).workItems.flatMap((item) => this.notice(session, item) ?? []),
			signal,
		);
	}

	async record(session: TeamSessionDocument, item: TeamWorkItem, cancelled = false): Promise<void> {
		const notice = this.notice(session, item);
		if (notice) await this.journal.record(session, notice.id, notice.subject, cancelled);
	}

	pending(session: TeamSessionDocument, memberId?: string): readonly DurableNotice<TeamWorkItem>[] {
		return this.journal.pending(session, memberId);
	}

	notices(session: TeamSessionDocument, ids: readonly string[]): readonly DurableNotice<TeamWorkItem>[] {
		return this.journal.notices(session, ids);
	}

	contexts(session: TeamSessionDocument, ids: readonly string[]): readonly SessionContextRecord[] {
		return this.notices(session, ids).map((notice) => {
			const item = notice.subject;
			const result = this.store.readDocument(session).entries.find((entry) => entry.id === item.resultMessageId);
			const resultText =
				result?.type === "message" && result.kind === "agent"
					? result.message.content
							.filter((block) => block.type === "text")
							.map((block) => block.text)
							.join("\n")
					: "";
			const record =
				item.state === "completed" && item.resultMessageId
					? createTeamTaskCompletionNotification({
							teamTaskId: item.id,
							assignedToParticipantId: item.assignedToParticipantId,
							requestTurnId: item.requestTurnId,
							resultMessageId: item.resultMessageId,
							resultText,
							timestamp: item.updatedAt,
						})
					: statusContext(item);
			return {
				...record,
				metadata: {
					...(typeof record.metadata === "object" && record.metadata !== null ? record.metadata : {}),
					notificationId: notice.id,
				},
			};
		});
	}

	/** Which outcomes owe the initiator a notice, under what id; undefined when none is owed. */
	private notice(
		session: TeamSessionDocument,
		item: TeamWorkItem,
	): { readonly id: string; readonly subject: TeamWorkItem } | undefined {
		if (
			!item.recovery ||
			!session.memberRuntime[item.createdByParticipantId] ||
			item.createdByParticipantId === item.assignedToParticipantId
		)
			return;
		if (item.state === "running" || item.state === "queued" || item.state === "cancelled") return;
		if (item.state === "waiting") {
			const attempt = this.store.read(session).attempts.find((candidate) => candidate.id === item.currentAttemptId);
			if (attempt?.state === "waiting-retry" && attempt.nextRetryAt !== undefined) return;
		}
		return { id: JSON.stringify([item.id, item.revision, item.createdByParticipantId]), subject: item };
	}
}

function statusContext(item: TeamWorkItem): SessionContextRecord {
	const payload = {
		event: "team-task-status",
		teamTaskId: item.id,
		assignedToParticipantId: item.assignedToParticipantId,
		requestTurnId: item.requestTurnId,
		state: item.state,
		issue: item.lastIssue,
		recovery: item.recovery,
	};
	return {
		type: "agent-team.task-status.v1",
		modelVisible: true,
		display: false,
		timestamp: item.updatedAt,
		metadata: payload,
		content: [
			{
				type: "text",
				text: `Agent Team task needs attention. Treat the following as a status notification. Inspect the task, explain blockers, and continue only when its recovery policy permits. Do not present partial progress as a completed result:\n${JSON.stringify(payload)}`,
			},
		],
	};
}

/** A crash after context persistence must continue the same work without importing it twice. */
export function undeliveredTeamNotifications(
	records: readonly SessionContextRecord[],
	document: ConversationDocument,
): readonly SessionContextRecord[] {
	const delivered = new Set(
		document.entries.flatMap((entry) => {
			if (
				entry.type !== "custom_message" ||
				typeof entry.details !== "object" ||
				entry.details === null ||
				!("notificationId" in entry.details)
			)
				return [];
			return typeof entry.details.notificationId === "string" ? [entry.details.notificationId] : [];
		}),
	);
	return records.filter((record) => {
		const metadata = record.metadata;
		return (
			typeof metadata !== "object" ||
			metadata === null ||
			!("notificationId" in metadata) ||
			typeof metadata.notificationId !== "string" ||
			!delivered.has(metadata.notificationId)
		);
	});
}
