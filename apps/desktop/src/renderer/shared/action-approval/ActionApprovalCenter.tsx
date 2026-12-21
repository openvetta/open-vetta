import { useSetAtom } from "jotai";
import { useEffect } from "react";
import { autoRejectActionApprovalAtom, enqueueActionApprovalAtom } from "../store/action-approval-atoms";

export function ActionApprovalCenter(): null {
	const enqueue = useSetAtom(enqueueActionApprovalAtom);
	const autoReject = useSetAtom(autoRejectActionApprovalAtom);

	useEffect(() => {
		const disposeRequest = window.vetta.actionApproval.onRequest((request) => {
			enqueue(request);
		});
		const disposeTimeout = window.vetta.actionApproval.onTimeout((event) => {
			autoReject(event.approvalId);
		});
		// 等本次提交的所有被动副作用跑完再通知主进程：重新加载后的主进程事件
		// （审批、通知跳转、截图结果）只会在渲染端挂好监听器后再发送。
		queueMicrotask(() => window.vetta?.appLifecycle?.reportRendererIpcReady?.());
		return () => {
			disposeRequest();
			disposeTimeout();
		};
	}, [autoReject, enqueue]);

	return null;
}
