import type { spacesAtom } from "@shared/store/spaces";
import { spaceOf } from "@shared/store/spaces";
import type { ExtractAtomValue } from "jotai";

export async function readSpaceRemoval(state: ExtractAtomValue<typeof spacesAtom>, id: string, cwd: string) {
	const [config, sessions] = await Promise.all([
		window.vetta.config.get(),
		cwd ? window.vetta.session.listSessions(cwd) : Promise.resolve([]),
	]);
	const projectInSpace = (project: { path: string }) => spaceOf(state, { kind: "project", key: project.path }) === id;
	return {
		projects: config.projects.filter(projectInSpace),
		archived: config.archivedProjects.filter(projectInSpace),
		sessions: sessions.filter((session) => spaceOf(state, { kind: "conversation", key: session.path }) === id),
	};
}

export type SpaceRemovalContents = Awaited<ReturnType<typeof readSpaceRemoval>>;

export async function runningSpaceConversations(contents: SpaceRemovalContents): Promise<string[]> {
	const running = new Set(await window.vetta.session.listRunning());
	return contents.sessions
		.filter((session) => running.has(session.path))
		.map((session) => session.name || session.firstMessage || session.path);
}
