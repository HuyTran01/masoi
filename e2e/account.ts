import { expect, test, type APIRequestContext } from '@playwright/test';

/** The whole suite shares one address and its 30 sign-in calls a minute: wait the limit out. */
export async function newAccount(request: APIRequestContext, data: { username: string; password: string; displayName: string }) {
  test.setTimeout(240_000);
  let res = await request.post('/api/accounts/register', { data });
  await expect
    .poll(async () => (res.status() === 429 ? (res = await request.post('/api/accounts/register', { data })).status() : res.status()), { timeout: 75_000, intervals: [5_000] })
    .toBe(200);
  return (await res.json()) as { token: string; account: { id: string; displayName: string; avatar: string } };
}
