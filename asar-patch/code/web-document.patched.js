import { r as NATIVE_ACCESS_HEADER } from "./desktop-contract-2kCRj8Bl.js";
import { extname, resolve, sep } from "node:path";
import { readFile } from "node:fs/promises";
//#region src/web-document.ts
const MOSS_DIR = "D:/Program Files/DSH NEXT/resources/moss-boot";
async function mossRead(file) { return await readFile(MOSS_DIR + "/" + file); }
async function mossHead() { try { return (await mossRead("head.html")).toString(); } catch { return ""; } }
const MIME = {
	".html": "text/html; charset=utf-8",
	".js": "text/javascript; charset=utf-8",
	".css": "text/css; charset=utf-8",
	".svg": "image/svg+xml",
	".json": "application/json",
	".woff2": "font/woff2",
	".png": "image/png",
	".ico": "image/x-icon"
};
const APP_BOOT_SCRIPT = "<script>globalThis.__DSH_BOOT_READY__ = Promise.withResolvers()<\/script>";
const LIGHT_BOOT_TOKENS = `background: #fff !important;
  --dsw-alias-bg-base: #fff;
  --dsw-alias-label-primary: #0f1115;
  --dsw-alias-label-secondary: #61666b;
  --dsw-alias-label-tertiary: #81858c;
  --dsw-alias-border-l2: rgb(0 0 0 / 10%);
  --dsw-alias-brand-primary: #0f1115;`;
const DARK_BOOT_TOKENS = `background: #000 !important;
  --dsw-alias-bg-base: #000;
  --dsw-alias-label-primary: #f9fafb;
  --dsw-alias-label-secondary: #cfd3d6;
  --dsw-alias-label-tertiary: #adb2b8;
  --dsw-alias-border-l2: rgb(255 255 255 / 12%);
  --dsw-alias-brand-primary: #f9fafb;`;
const PRE_BOOT_DARK_RULES = `html:not([data-ds-theme-source]):has(#root:empty), html:not([data-ds-theme-source]):has([data-dsh-boot]) { color-scheme: dark; background: #000 !important; }
html:not([data-ds-theme-source]) body:has(#root:empty), html:not([data-ds-theme-source]) body:has([data-dsh-boot]) { background: #000 !important; --dsw-alias-label-primary: #f9fafb; }
html:not([data-ds-theme-source]) [data-dsh-boot] {
  ${DARK_BOOT_TOKENS}
}`;
function loadingStyle(theme = "system") {
	const preBootDark = theme === "dark" ? `\n${PRE_BOOT_DARK_RULES}` : theme === "system" ? `\n@media (prefers-color-scheme: dark) {\n${PRE_BOOT_DARK_RULES}\n}` : "";
	return `<style id="dsh-next-loading-style">
html:has(#root:empty), html:has([data-dsh-boot]) { color-scheme: light; background: #fff !important; }
body:has(#root:empty), body:has([data-dsh-boot]) { background: #fff !important; --dsw-alias-label-primary: #0f1115; }
[data-dsh-boot] {
  ${LIGHT_BOOT_TOKENS}
}${preBootDark}
html:has(body[data-ds-dark-theme]):has(#root:empty), html:has(body[data-ds-dark-theme]):has([data-dsh-boot]) { color-scheme: dark; background: #000 !important; }
body[data-ds-dark-theme]:has(#root:empty), body[data-ds-dark-theme]:has([data-dsh-boot]) { background: #000 !important; --dsw-alias-label-primary: #f9fafb; }
body[data-ds-dark-theme] [data-dsh-boot] {
  ${DARK_BOOT_TOKENS}
}
</style>`;
}
async function serveWebDocument(request, root, waitForHost = true, loadingTheme = "system") {
	if (!["GET", "HEAD"].includes(request.method)) return new Response(null, { status: 405 });
	const url = new URL(request.url);
	let pathname;
	try {
		pathname = decodeURIComponent(url.pathname);
	} catch {
		return new Response(null, { status: 400 });
	}
	if (pathname === "/assets/moss-boot.js") {
		try {
			const moss = await mossRead("boot.js");
			return new Response(request.method === "HEAD" ? null : moss, { headers: { "content-type": MIME[".js"] } });
		} catch {}
	}
	const target = resolve(root, "." + (pathname === "/" ? "/index.html" : pathname));
	const directory = resolve(root);
	if (!target.startsWith(directory + sep)) return new Response(null, { status: 403 });
	let body;
	try {
		body = await readFile(target);
	} catch (error) {
		if (error.code === "ENOENT") return new Response(null, { status: 404 });
		throw error;
	}
	const content = waitForHost && (pathname === "/" || pathname === "/index.html") ? body.toString().replace("<head>", "<head>" + loadingStyle(loadingTheme) + APP_BOOT_SCRIPT + await mossHead()) : new Uint8Array(body);
	return new Response(request.method === "HEAD" ? null : content, { headers: { "content-type": MIME[extname(target)] ?? "application/octet-stream" } });
}
async function authenticateWebHost(url, nativeToken) {
	const response = await fetch(url, {
		redirect: "manual",
		...nativeToken ? { headers: { [NATIVE_ACCESS_HEADER]: nativeToken } } : {}
	});
	const cookie = response.headers.get("set-cookie");
	await response.body?.cancel();
	if (response.status !== 303 || cookie === null) throw new Error("Desktop Host authentication failed");
	const end = cookie.indexOf(";");
	return end < 0 ? cookie : cookie.slice(0, end);
}
const WITHHELD_RESPONSE_HEADERS = [
	"set-cookie",
	"content-encoding",
	"content-length",
	"transfer-encoding",
	"connection",
	"keep-alive",
	"te",
	"trailer",
	"upgrade",
	"proxy-authenticate",
	"proxy-authorization"
];
const PLUGIN_BUNDLE_PATH = /^\/plugins\//u;
async function forwardWebRequest(request, host, cookie, nativeToken) {
	const source = new URL(request.url);
	const origin = request.headers.get("origin");
	if (source.protocol !== "dsh-app:" || source.host !== "app" || source.username || source.password || !nativeToken) return new Response(null, { status: 403 });
	if (origin !== null && origin !== "dsh-app://app") return new Response(null, { status: 403 });
	if (source.pathname === "/inspector/devtools/devtools_app.html" && ["GET", "HEAD"].includes(request.method)) {
		const endpoint = new URL(host);
		if (endpoint.protocol !== "http:" || endpoint.hostname !== "127.0.0.1" || endpoint.username || endpoint.password) return new Response(null, { status: 503 });
		endpoint.pathname = "/inspector/devtools/cdp";
		endpoint.search = "";
		endpoint.hash = "";
		for (const id of source.searchParams.getAll("clientSourceId")) endpoint.searchParams.append("clientSourceId", id);
		const connection = endpoint.host + endpoint.pathname + endpoint.search;
		if (source.searchParams.getAll("ws").length !== 1 || source.searchParams.get("ws") !== connection || source.searchParams.has("wss")) {
			source.searchParams.delete("wss");
			source.searchParams.set("ws", connection);
			return new Response(null, {
				status: 302,
				headers: {
					location: source.href,
					"cache-control": "no-store"
				}
			});
		}
	}
	const target = new URL(host);
	target.pathname = source.pathname;
	target.search = source.search;
	const headers = new Headers(request.headers);
	for (const name of [
		"host",
		"origin",
		"cookie",
		"sec-fetch-site",
		NATIVE_ACCESS_HEADER
	]) headers.delete(name);
	headers.set("cookie", cookie);
	headers.set(NATIVE_ACCESS_HEADER, nativeToken);
	headers.set("origin", target.origin);
	headers.set("sec-fetch-site", "same-origin");
	const init = {
		method: request.method,
		headers,
		body: request.body,
		signal: request.signal,
		duplex: "half",
		redirect: "manual"
	};
	const response = await fetch(target, init);
	const outgoing = new Headers(response.headers);
	for (const name of WITHHELD_RESPONSE_HEADERS) outgoing.delete(name);
	if (PLUGIN_BUNDLE_PATH.test(source.pathname)) outgoing.set("cache-control", "no-store");
	return new Response(response.body, {
		status: response.status,
		headers: outgoing
	});
}
//#endregion
export { serveWebDocument as a, loadingStyle as i, authenticateWebHost as n, forwardWebRequest as r, APP_BOOT_SCRIPT as t };

//                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             