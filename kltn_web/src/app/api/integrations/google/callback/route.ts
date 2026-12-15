import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { audit } from "@/lib/audit";
import { AppError } from "@/lib/errors";
import { requireActiveGoogleUser } from "@/modules/google/access";
import {
  completeGoogleOAuthConnection,
  getGoogleOAuthRedirectUri,
  getGoogleOAuthResultPath,
  GOOGLE_OAUTH_RETURN_TO_COOKIE,
  GOOGLE_OAUTH_STATE_COOKIE,
  GOOGLE_OAUTH_USER_COOKIE,
  GOOGLE_OAUTH_VERIFIER_COOKIE,
  isValidOAuthState,
} from "@/modules/google/oauth";

export const runtime = "nodejs";

function clearOAuthCookies(response: NextResponse) {
  const options = { path: "/api/integrations/google", maxAge: 0 };
  response.cookies.set(GOOGLE_OAUTH_STATE_COOKIE, "", options);
  response.cookies.set(GOOGLE_OAUTH_VERIFIER_COOKIE, "", options);
  response.cookies.set(GOOGLE_OAUTH_RETURN_TO_COOKIE, "", options);
  response.cookies.set(GOOGLE_OAUTH_USER_COOKIE, "", options);
  return response;
}

function resultRedirect(returnTo: string | undefined, status: string) {
  // Resolve the result on the host visible to the browser through the proxy.
  return clearOAuthCookies(new NextResponse(null, {
    status: 307,
    headers: { Location: getGoogleOAuthResultPath(returnTo, status) },
  }));
}

export async function GET(request: Request) {
  const cookieStore = await cookies();
  const returnTo = cookieStore.get(GOOGLE_OAUTH_RETURN_TO_COOKIE)?.value;
  const requestUrl = new URL(request.url);

  if (requestUrl.searchParams.has("error")) {
    return resultRedirect(returnTo, "cancelled");
  }

  const expectedState = cookieStore.get(GOOGLE_OAUTH_STATE_COOKIE)?.value;
  const expectedUserId = cookieStore.get(GOOGLE_OAUTH_USER_COOKIE)?.value;
  const verifier = cookieStore.get(GOOGLE_OAUTH_VERIFIER_COOKIE)?.value;
  const state = requestUrl.searchParams.get("state");
  const code = requestUrl.searchParams.get("code");
  if (!isValidOAuthState(expectedState, state) || !verifier || !code) {
    return resultRedirect(returnTo, "invalid_state");
  }

  try {
    const user = await requireActiveGoogleUser();
    if (!expectedUserId || expectedUserId !== user.id) {
      return resultRedirect(returnTo, "invalid_session");
    }
    const result = await completeGoogleOAuthConnection({
      userId: user.id,
      code,
      codeVerifier: verifier,
      redirectUri: getGoogleOAuthRedirectUri(request.url),
    });
    await audit({
      userId: user.id,
      action: "google.oauth.connect",
      entityType: "GoogleOAuthConnection",
      entityId: user.id,
      detail: JSON.stringify({ googleEmail: result.googleEmail }),
    });
    return resultRedirect(returnTo, "connected");
  } catch (error) {
    if (error instanceof AppError && error.code === "GOOGLE_OAUTH_RECONNECT_REQUIRED") {
      return resultRedirect(returnTo, "missing_permissions");
    }
    return resultRedirect(returnTo, "connection_error");
  }
}
