import { NextResponse } from "next/server";
import { requireActiveGoogleUser } from "@/modules/google/access";
import {
  buildGoogleAuthorizationUrl,
  createPkceChallenge,
  generateOAuthState,
  generatePkceVerifier,
  getGoogleOAuthRedirectUri,
  getGoogleOAuthResultPath,
  GOOGLE_OAUTH_COOKIE_MAX_AGE,
  GOOGLE_OAUTH_RETURN_TO_COOKIE,
  GOOGLE_OAUTH_STATE_COOKIE,
  GOOGLE_OAUTH_USER_COOKIE,
  GOOGLE_OAUTH_VERIFIER_COOKIE,
  normalizeReturnTo,
} from "@/modules/google/oauth";
import { getGoogleOAuthCredentials } from "@/modules/google/settings";

export const runtime = "nodejs";

export async function GET(request: Request) {
  try {
    const user = await requireActiveGoogleUser();
    const credentials = await getGoogleOAuthCredentials();
    const requestUrl = new URL(request.url);
    const returnTo = normalizeReturnTo(requestUrl.searchParams.get("returnTo"));
    const state = generateOAuthState();
    const verifier = generatePkceVerifier();
    const redirectUri = getGoogleOAuthRedirectUri(request.url);
    const authorizationUrl = buildGoogleAuthorizationUrl({
      clientId: credentials.clientId,
      redirectUri,
      state,
      codeChallenge: createPkceChallenge(verifier),
      workspaceDomain: credentials.workspaceDomain,
    });

    const response = NextResponse.redirect(authorizationUrl);
    const cookieOptions = {
      httpOnly: true,
      sameSite: "lax" as const,
      secure: process.env.NODE_ENV === "production",
      path: "/api/integrations/google",
      maxAge: GOOGLE_OAUTH_COOKIE_MAX_AGE,
    };
    response.cookies.set(GOOGLE_OAUTH_STATE_COOKIE, state, cookieOptions);
    response.cookies.set(GOOGLE_OAUTH_VERIFIER_COOKIE, verifier, cookieOptions);
    response.cookies.set(GOOGLE_OAUTH_RETURN_TO_COOKIE, returnTo, cookieOptions);
    response.cookies.set(GOOGLE_OAUTH_USER_COOKIE, user.id, cookieOptions);
    return response;
  } catch {
    return new NextResponse(null, {
      status: 307,
      headers: { Location: getGoogleOAuthResultPath(undefined, "configuration_error") },
    });
  }
}
