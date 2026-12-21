// @vitest-environment jsdom

import type { ChatConversationItem } from "@shared/store/chat-atoms";
import { cleanup, render, screen } from "@testing-library/react";
import { atom } from "jotai";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { EventMessage } from "./event-message";
import { ConversationFeedContext, createConversationFeed } from "./feed";
import { ConversationMessageScope } from "./message-scope";

vi.mock("react-i18next", () => ({ useTranslation: () => ({ t: (key: string) => key }) }));

const compaction: ChatConversationItem = {
	id: "event-1",
	kind: "event",
	event: { kind: "compaction", summary: "Earlier work" },
} as ChatConversationItem;

function Row({ children }: { readonly children: ReactNode }) {
	const feed = createConversationFeed({
		key: "conversation",
		items: atom<readonly ChatConversationItem[]>([compaction]),
		workspace: { id: "/repo", cwd: "/repo", runtimeIds: [] },
	});
	return (
		<ConversationFeedContext.Provider value={feed}>
			<ConversationMessageScope row={{ message: compaction, index: 0, isTail: true, isLastUserMessage: false }}>
				{children}
			</ConversationMessageScope>
		</ConversationFeedContext.Provider>
	);
}

afterEach(cleanup);

describe("EventMessage parts", () => {
	it("renders an event only through the part of its kind", () => {
		const { rerender } = render(
			<Row>
				<EventMessage.Root>
					<EventMessage.Compaction />
				</EventMessage.Root>
			</Row>,
		);
		expect(screen.getByText("messageList.compactionBoundary")).toBeTruthy();

		rerender(
			<Row>
				<EventMessage.Root />
			</Row>,
		);
		expect(screen.queryByText("messageList.compactionBoundary")).toBeNull();
	});
});
