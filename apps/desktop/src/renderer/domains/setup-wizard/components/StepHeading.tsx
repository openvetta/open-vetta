/** 每一步顶上的大标题与一句说明；不带图标框，层次只靠字号与留白。 */
export function StepHeading({ title, subtitle }: { title: string; subtitle: string }): JSX.Element {
	return (
		<header>
			<h2 className="text-[26px] leading-tight font-semibold tracking-tight text-foreground">{title}</h2>
			<p className="mt-2.5 text-[13px] leading-relaxed text-muted-foreground">{subtitle}</p>
		</header>
	);
}
