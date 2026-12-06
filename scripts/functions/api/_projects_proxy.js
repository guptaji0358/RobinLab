/**
 * Shared proxy helper for forwarding /api/projects* and /api/metadata*
 * from Cloudflare Pages to the hosted FastAPI projects_service.
 */
export async function proxyProjectsApi(context) {
  const { request, env } = context;
  const base = (env && env.PROJECTS_API_URL ? String(env.PROJECTS_API_URL).trim() : "").replace(/\/+$/, "");
  if (!base) {
    return new Response(
      JSON.stringify({ error: "projects_api_not_configured" }),
      {
        status: 503,
        headers: {
          "Content-Type": "application/json; charset=utf-8",
          "Cache-Control": "no-store",
        },
      }
    );
  }

  const incomingUrl = new URL(request.url);
  const targetUrl = `${base}${incomingUrl.pathname}${incomingUrl.search}`;

  const headers = new Headers();
  const accept = request.headers.get("Accept");
  if (accept) headers.set("Accept", accept);
  const contentType = request.headers.get("Content-Type");
  if (contentType) headers.set("Content-Type", contentType);
  const auth = request.headers.get("Authorization");
  if (auth) headers.set("Authorization", auth);

  const init = {
    method: request.method,
    headers,
  };
  if (request.method !== "GET" && request.method !== "HEAD") {
    init.body = await request.arrayBuffer();
  }

  try {
    const upstream = await fetch(targetUrl, init);
    const respHeaders = new Headers(upstream.headers);
    respHeaders.set("Cache-Control", "no-store");
    return new Response(upstream.body, {
      status: upstream.status,
      headers: respHeaders,
    });
  } catch {
    return new Response(
      JSON.stringify({ error: "projects_api_unreachable" }),
      {
        status: 502,
        headers: {
          "Content-Type": "application/json; charset=utf-8",
          "Cache-Control": "no-store",
        },
      }
    );
  }
}
