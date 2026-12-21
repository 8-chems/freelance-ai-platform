export const maxDuration = 30;

// TODO: Turnstile check, per-IP + per-session rate limit, per-tenant daily token budget, session message cap,
// then stream via AI SDK. tenantId from the page slug on the server, never from the request body.
export async function POST() {
  return new Response("Not implemented", { status: 501 });
}
