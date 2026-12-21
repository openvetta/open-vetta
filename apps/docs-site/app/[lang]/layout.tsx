import { Analytics } from "@vercel/analytics/next";
import { cn } from "@/lib/cn";
import { displaySerif } from "@/lib/fonts";
import { docsI18n, isDocsLanguage, localeConfig } from "@/lib/i18n";
import { buildRootMetadata } from "@/lib/seo/metadata";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import type { ReactNode } from "react";
import "../global.css";

export const metadata: Metadata = buildRootMetadata();

// The language comes from the route, which the i18n proxy fills in from the visitor's
// cookie or Accept-Language. Reading request headers here would render every page per request.
export function generateStaticParams() {
	return docsI18n.languages.map((lang) => ({ lang }));
}

export default async function RootLayout({ params, children }: { params: Promise<{ lang: string }>; children: ReactNode }) {
	const { lang } = await params;
	if (!isDocsLanguage(lang)) notFound();

	return (
		<html
			lang={localeConfig[lang].htmlLang}
			className={cn(displaySerif.variable, "scroll-smooth border-t-2 border-vetta-coral")}
			suppressHydrationWarning
		>
			<head>
				<link rel="alternate" type="text/markdown" href="/llms.txt" title="LLMs Index" />
			</head>
			<body className="flex min-h-screen flex-col bg-fd-background text-fd-foreground">
				{children}
				<Analytics />
			</body>
		</html>
	);
}
