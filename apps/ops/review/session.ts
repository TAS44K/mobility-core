import createClient from 'openapi-fetch';
import type { paths } from '../src/generated/api';

// This presentation build has no identity, credentials, or network transport.
// Only the public map and client configuration is available on the review host.
const client = createClient<paths>({
  baseUrl: 'https://ops-review.invalid',
  fetch: async (request) => {
    if (request.method === 'GET' && new URL(request.url).pathname === '/bootstrap') {
      return fetch('/bootstrap', { signal: request.signal });
    }
    return Response.json(
      {
        error: {
          code: 'review_offline',
          message: 'Operational records are disconnected in this preview.',
        },
      },
      { status: 503 },
    );
  },
});
const session = { client, account: null, logout: async () => {} };
export function useAuth() {
  return { account: null, session, restoring: false };
}
