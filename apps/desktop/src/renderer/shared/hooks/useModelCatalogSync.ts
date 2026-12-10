import { modelCatalog } from "@shared/store/model-catalog";
import { useEffect } from "react";

/**
 * 应用级本地模型目录保鲜：挂载时、窗口重新获得焦点时、窗口从后台切回可见时，
 * 按 TTL 重新校验本地 models.json。
 *
 * 外部工具改写 models.json 后收到主进程变更广播时强制刷新，不必重启应用。
 * TTL 与失败冷却在 modelCatalog 内部判定，这里只负责接线，不做节流。
 */
export function useModelCatalogSync(): void {
	useEffect(() => {
		const revalidate = (): void => {
			void modelCatalog.revalidate();
		};
		const onVisibilityChange = (): void => {
			if (document.visibilityState === "visible") revalidate();
		};
		revalidate();
		const disposeModelChanged = window.vetta.models.onChanged?.(() => {
			void modelCatalog.revalidate({ force: true });
		});
		window.addEventListener("focus", revalidate);
		document.addEventListener("visibilitychange", onVisibilityChange);
		return () => {
			window.removeEventListener("focus", revalidate);
			document.removeEventListener("visibilitychange", onVisibilityChange);
			disposeModelChanged?.();
		};
	}, []);
}
