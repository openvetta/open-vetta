// @vitest-environment jsdom

import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createElement, type ReactNode, useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AgentProfile } from "@/shared/agent-profiles";
import { resetAgentProfileDirectoryForTest } from "@shared/agent-teams/agent-profile-directory";
import { NewSessionAgentSelector } from "./NewSessionAgentSelector";
import { DefaultNewSessionHero } from "./NewSessionHero";
import type { NewSessionTargetKey } from "./target";
import { useNewSessionTargetIdentity } from "./useNewSessionTargetIdentity";

// hero 与选择器里的头像都挂着 motion；这里只关心 DOM 结构，动画一律退化成普通元素。
vi.mock("motion/react", () => ({
	AnimatePresence: ({ children }: { children?: ReactNode }) => <>{children}</>,
	motion: new Proxy(
		{},
		{
			get:
				(_target, tag: string) =>
				({ children, ...rest }: { children?: ReactNode }) =>
					createElement(tag, domProps(rest), children),
		},
	),
	useAnimation: () => ({ set: () => {}, start: async () => {}, stop: () => {} }),
	useReducedMotion: () => true,
}));

/** motion 专属 props 不能透传给 DOM，否则 React 会对每个未知属性告警。 */
function domProps(props: Record<string, unknown>): Record<string, unknown> {
	const motionOnly = new Set(["animate", "exit", "initial", "transition", "variants", "whileHover", "whileTap"]);
	return Object.fromEntries(Object.entries(props).filter(([key]) => !motionOnly.has(key)));
}
vi.mock("./ornament/HeroOrnamentSlot", () => ({ HeroOrnamentSlot: () => null }));
vi.mock("@vetta-org/theme-sdk", () => ({ useThemeComponent: (_key: string, fallback: unknown) => fallback }));
vi.mock("react-i18next", () => ({
	useTranslation: () => ({
		t: (key: string) => key,
	}),
}));

afterEach(cleanup);

/** 新会话页的真实接线：选择器改 target，hero 通过同一份名录解析出身份。 */
function Harness(): JSX.Element {
	const [targetKey, setTargetKey] = useState<NewSessionTargetKey | null>(null);
	const identity = useNewSessionTargetIdentity(targetKey);
	return (
		<>
			<NewSessionAgentSelector selectedKey={targetKey} onSelect={setTargetKey} />
			<DefaultNewSessionHero
				avatarAutoplay={false}
				greetingTitle="Hi, Ada"
				identity={identity}
				mounted
				subtitle="今天想做点什么"
				subtitleTrailing={<span>star-link</span>}
			/>
		</>
	);
}

function profile(id: string, name: string, description: string): AgentProfile {
	return {
		id,
		revision: 1,
		name,
		description,
		mentionHandle: id,
		blueprintId: `plugin:preset-agent:${id}`,
		abilities: { selectionMode: "all", skills: [], mcpServers: [], plugins: [] },
		createdAt: 0,
		updatedAt: 0,
	};
}

describe("new session hero identity", () => {
	const agent = profile("researcher", "Researcher", "Finds evidence and verifies it.");
	const auditor = profile("auditor", "Auditor", "Reviews the work.");

	beforeEach(() => {
		// 浮层里的列表靠 ResizeObserver 判断要不要渐隐，jsdom 没有它。
		vi.stubGlobal(
			"ResizeObserver",
			class {
				observe(): void {}
				unobserve(): void {}
				disconnect(): void {}
			},
		);
		resetAgentProfileDirectoryForTest();
		Object.defineProperty(window, "vetta", {
			configurable: true,
			value: { agentProfiles: { list: vi.fn(async () => [agent, auditor]), onChanged: () => () => {} } },
		});
	});

	async function pick(name: string): Promise<void> {
		const user = userEvent.setup();
		await user.click(screen.getAllByRole("button")[0]!);
		await user.click(await screen.findByRole("option", { name: new RegExp(name) }));
	}

	it("greets the user until a target is picked", () => {
		render(<Harness />);

		expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("Hi, Ada");
		expect(screen.getByText("今天想做点什么")).toBeDefined();
	});

	it("appends the trailing link to the greeting, and drops it once a target is picked", async () => {
		render(<Harness />);
		expect(screen.getByText("star-link").closest("p")?.textContent).toBe("今天想做点什么 star-link");

		await pick(agent.name);

		expect(screen.queryByText("star-link")).toBeNull();
	});

	it("shows the picked agent's name, description and avatar in place of the greeting", async () => {
		render(<Harness />);

		await pick(agent.name);

		expect(screen.getByRole("heading", { level: 1 }).textContent).toBe(agent.name);
		expect(screen.getByText(agent.description)).toBeDefined();
		expect(window.document.querySelectorAll(".ns-hero-avatar-slot img")).toHaveLength(1);
	});

	it("swaps identities when the pick changes", async () => {
		render(<Harness />);

		await pick(agent.name);
		await pick(auditor.name);

		expect(screen.getByRole("heading", { level: 1 }).textContent).toBe(auditor.name);
		expect(screen.getByText(auditor.description)).toBeDefined();
		expect(window.document.querySelectorAll(".ns-hero-avatar-slot img")).toHaveLength(1);
	});

	it("keeps the avatars mounted while the slot collapses back to the greeting", async () => {
		render(<Harness />);

		await pick(agent.name);
		const user = userEvent.setup();
		await user.click(screen.getAllByRole("button")[0]!);
		await user.click(await screen.findByText("newSession.agentSelector.clear"));

		expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("Hi, Ada");
		const slot = window.document.querySelector(".ns-hero-avatar-slot");
		expect(slot?.getAttribute("data-visible")).toBe("false");
		// 收起是宽度过渡，头像必须还在，否则会先凭空消失再收一个空盒子。
		expect(slot?.querySelectorAll("img")).toHaveLength(1);
	});
});
