import { useNavigate } from "@tanstack/react-router";
import { useTranslation } from "react-i18next";

/** 模型菜单底栏最右侧：一键进入设置页的「模型」，进入前先收起菜单。 */
export function ModelSettingsButton({ onBeforeNavigate }: { readonly onBeforeNavigate: () => void }): JSX.Element {
	const { t } = useTranslation("common");
	const navigate = useNavigate();
	const label = t("modelSelect.openSettings");
	return (
		<button
			type="button"
			onClick={() => {
				onBeforeNavigate();
				void navigate({ to: "/settings/$tab", params: { tab: "models" }, search: {} });
			}}
			aria-label={label}
			title={label}
			className="no-drag inline-flex size-7 shrink-0 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-accent/60 hover:text-foreground"
		>
			<span aria-hidden="true" className="icon-[solar--settings-linear] size-3.5" />
		</button>
	);
}
