import { join } from "node:path";
import { WorkingCopyService } from "@vetta/runtime-node/working-copy";
import { getRuntimeManager } from "../runtimes/manager.js";
import { vettaRootDir } from "../runtimes/paths.js";

let desktopWorkingCopies: WorkingCopyService | undefined;

/** One service per process, so landings never overlap. Copies live under `~/.vetta/swarm/working-copies`. */
export function getDesktopWorkingCopies(): WorkingCopyService {
	desktopWorkingCopies ??= new WorkingCopyService({
		root: join(vettaRootDir(), "swarm", "working-copies"),
		resolveGit: async () => {
			const { git } = await getRuntimeManager().getStatus();
			return git.available ? (git.executablePath ?? null) : null;
		},
	});
	return desktopWorkingCopies;
}
