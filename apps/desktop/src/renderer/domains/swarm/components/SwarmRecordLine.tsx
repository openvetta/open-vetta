import { activeSessionAtom } from "@shared/store/atoms";
import { SwarmRecordLineView } from "@vetta-org/theme-ui/swarm";
import { useAtomValue } from "jotai";
import { useOpenSwarmRecord } from "../swarm-hooks";
import { useSwarmLabels } from "../swarm-labels";
import type { SwarmRecordSummary } from "../swarm-records";

/** An ended swarm in the conversation, under the turn that finished it; opens that swarm in the panel. */
export function SwarmRecordLine({
	runtimeId,
	record,
}: {
	readonly runtimeId: string;
	readonly record: SwarmRecordSummary;
}): JSX.Element {
	const labels = useSwarmLabels();
	const open = useOpenSwarmRecord(runtimeId, useAtomValue(activeSessionAtom)?.cwd);
	return (
		<div className="mt-3" data-swarm-record={record.swarmId}>
			<SwarmRecordLineView
				goal={record.goal}
				tasks={record.tasks}
				workers={record.workerCount}
				labels={labels}
				onOpen={() => open(record.swarmId)}
			/>
		</div>
	);
}
