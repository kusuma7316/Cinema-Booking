import { NextResponse, type NextRequest } from "next/server";

// Cross-site request protection for the JSON API. The session cookie is SameSite=Lax, which stops other sites
// riding a signed-in session, but not "login CSRF" (signing a victim into an attacker's account) or form posts
// to endpoints that need no cookie. Browsers always send Origin on cross-site POSTs, so anything that names
// another origin is refused. Requests without Origin (curl, server-to-server, the test suite) pass.
export function proxy(request: NextRequest) {
  const origin = request.headers.get("origin");
  if (!origin || request.method === "GET" || request.method === "HEAD") return NextResponse.next();

  // Compare hosts with what the browser actually addressed (Host / X-Forwarded-Host), not the server's own
  // hostname: under `next start`, nextUrl reports "localhost" even when the browser used 127.0.0.1 or a domain.
  const allowedHosts = new Set([request.headers.get("x-forwarded-host"), request.headers.get("host")].filter(Boolean));
  if (process.env.APP_URL) allowedHosts.add(new URL(process.env.APP_URL).host);
  let originHost: string | null = null;
  try {
    originHost = new URL(origin).host;
  } catch {
    // "null" or malformed Origin: treat as cross-site
  }
  if (originHost && allowedHosts.has(originHost)) return NextResponse.next();

  return NextResponse.json({ error: "Cross-site request refused." }, { status: 403 });
}

export const config = { matcher: "/api/:path*" };
