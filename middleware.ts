import { NextRequest, NextResponse } from "next/server";
import { portalUserFromHeader } from "./app/lib/portalAuth";

export async function middleware(request: NextRequest) {
  const user = await portalUserFromHeader(request.headers.get("authorization"));
  if (user) {
    return NextResponse.next();
  }

  return new NextResponse("Authentication required.", {
    status: 401,
    headers: {
      "WWW-Authenticate": 'Basic realm="OptiMind Portal", charset="UTF-8"',
    },
  });
}

export const config = {
  matcher: ["/portal-86c7a4a1ee2f/:path*"],
};
