const WEB_ROOT = new URL("../web/", import.meta.url);

const MIME: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".ico": "image/x-icon",
};

function contentType(path: string): string {
  const dot = path.lastIndexOf(".");
  if (dot === -1) return "application/octet-stream";
  return MIME[path.slice(dot)] ?? "application/octet-stream";
}

function resolveWebPath(pathname: string): string | null {
  let path = pathname;
  if (path === "/" || path === "") {
    return "index.html";
  }
  if (path.endsWith("/")) {
    path = `${path}index.html`;
  } else if (!path.includes(".")) {
    path = `${path}/index.html`;
  }
  path = path.replace(/^\/+/, "");
  if (path.includes("..")) {
    return null;
  }
  return path;
}

export async function tryServeStatic(pathname: string, method: string): Promise<Response | null> {
  if (method !== "GET" && method !== "HEAD") {
    return null;
  }
  if (pathname.startsWith("/v1/")) {
    return null;
  }

  const relative = resolveWebPath(pathname);
  if (!relative) {
    return null;
  }

  const fileUrl = new URL(relative, WEB_ROOT);
  if (!fileUrl.pathname.startsWith(WEB_ROOT.pathname)) {
    return null;
  }

  try {
    const bytes = await Deno.readFile(fileUrl);
    if (method === "HEAD") {
      return new Response(null, {
        status: 200,
        headers: { "content-type": contentType(relative) },
      });
    }
    return new Response(bytes, {
      status: 200,
      headers: { "content-type": contentType(relative) },
    });
  } catch {
    return null;
  }
}
