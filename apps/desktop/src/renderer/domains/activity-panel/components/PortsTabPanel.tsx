import { PortsSplitView } from "@vetta-org/theme-ui/activity/PortsSplitView";
import { PortsTabPanelView } from "@vetta-org/theme-ui/activity/PortsTabPanelView";
import { usePortsTabPanelModel } from "../hooks/usePortsTabPanelModel";
import { useActivityTabLayout } from "../registry/activation-context";

/**
 * 端口面板：远程项目里把远端的服务接到本机来看。只在远程项目下上栏（见 ports-tab.tsx）。
 * 独立模式下左右分栏，窄栏与浮窗里上下排列。
 */
export function PortsTabPanel(): JSX.Element {
	const model = usePortsTabPanelModel();
	const standalone = useActivityTabLayout() === "standalone";
	return standalone ? <PortsSplitView {...model} /> : <PortsTabPanelView {...model} />;
}
