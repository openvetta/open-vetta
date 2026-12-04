import { DocsProvider } from "@/components/docs-provider";
import { StudioBanner } from "@/components/studio-banner";
import { isDocsLanguage } from "@/lib/i18n";
import { baseOptions } from "@/lib/layout.shared";
import { source } from "@/lib/source";
import { DocsLayout } from "fumadocs-ui/layouts/docs";
import type { ReactNode } from "react";
import { notFound } from "next/navigation";

interface LayoutProps {
	params: Promise<{ lang: string }>;
	children: ReactNode;
}

export default async function Layout({ params, children }: LayoutProps) {
	const { lang } = await params;
	if (!isDocsLanguage(lang)) notFound();

	return (
		<DocsProvider language={lang}>
			<DocsLayout
				tree={source.getPageTree(lang)}
				{...baseOptions(lang)}
				sidebar={{
					// Prefetch requests still run the locale proxy and can repeat for the same link.
					prefetch: false,
					banner: <StudioBanner language={lang} />,
				}}
			>
				{children}
			</DocsLayout>
		</DocsProvider>
	);
}
