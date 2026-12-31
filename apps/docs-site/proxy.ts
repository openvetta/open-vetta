import { NextResponse, type NextRequest } from "next/server";
import { getRequestLanguage, isDocsLanguage } from "./lib/i18n";

const LOCALE_COOKIE = "FD_LOCALE";

function hasMalformedPercentEncoding(pathname: string): boolean {
	try {
		decodeURIComponent(pathname);
		return false;
	} catch {
		return true;
	}
}

export function proxy(request: NextRequest): NextResponse {
	const url = request.nextUrl;

	if (hasMalformedPercentEncoding(url.pathname)) {
		return new NextResponse("Bad Request", { status: 400 });
	}

	const segments = url.pathname.split("/");
	const firstSegment = segments[1];

	if (firstSegment && isDocsLanguage(firstSegment)) {
		const target = url.clone();
		const rest = segments.slice(2).join("/");
		target.pathname = `${url.basePath}/${rest}`.replaceAll(/\/+/g, "/");
		const response = NextResponse.redirect(target);
		response.cookies.set(LOCALE_COOKIE, firstSegment);
		return response;
	}

	const locale = getRequestLanguage(request);
	const target = url.clone();
	target.pathname = `${url.basePath}/${locale}/${url.pathname}`.replaceAll(/\/+/g, "/");
	return NextResponse.rewrite(target);
}

export const config = {
	matcher: [
		"/((?!api|_next|images|llms(?:\\.txt|-full\\.txt)?|opengraph-image|twitter-image|robots\\.txt|sitemap\\.xml|favicon\\.svg|favicon\\.ico|[0-9a-f]{32}\\.txt$).*)",
	],
};
