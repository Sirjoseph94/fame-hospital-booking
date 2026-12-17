/**
 * What a Supabase email link (password recovery or invite) put in the URL it
 * redirected to. Implicit-flow links carry tokens in the hash; custom email
 * templates may send a `token_hash` query param instead.
 */
export interface AuthLinkParams {
  type?: string;
  accessToken?: string;
  refreshToken?: string;
  tokenHash?: string;
  errorDescription?: string;
}

export function parseAuthLink(url: string | null | undefined): AuthLinkParams {
  if (!url) {
    return {};
  }
  const hashIndex = url.indexOf("#");
  const queryIndex = url.indexOf("?");
  const query =
    queryIndex >= 0 ? url.slice(queryIndex + 1, hashIndex > queryIndex ? hashIndex : undefined) : "";
  const hash = hashIndex >= 0 ? url.slice(hashIndex + 1) : "";
  const params = new URLSearchParams(query);
  new URLSearchParams(hash).forEach((value, key) => params.set(key, value));

  const read = (key: string) => params.get(key) || undefined;
  return {
    type: read("type"),
    accessToken: read("access_token"),
    refreshToken: read("refresh_token"),
    tokenHash: read("token_hash"),
    errorDescription: read("error_description"),
  };
}

/** Invite links say so; anything else on the set-password screen is a recovery. */
export function isInviteLink(params: AuthLinkParams): boolean {
  return params.type === "invite";
}
