import type { Config, Context } from '@netlify/functions';
import { createApiRateState, createApiRouter } from '../../src/server/apiRouter.ts';
import { PresenceTracker } from '../../src/server/socialStore.ts';
import {
  createNetlifyBlobsStateStore,
  hasNetlifyBlobsEnv,
  MemoryStateStore,
  type StateStore,
} from '../../src/server/stateStore.ts';

// Process-scoped memory fallback ONLY when invoked directly in unit tests outside Netlify Blobs runtime.
const testFallbackStore = new MemoryStateStore();

// Module scope: warm invocations on one instance share rate limits and presence.
// shortcut: not shared across instances, move to a Blobs-backed limiter if abuse is seen.
let rateState = createApiRateState();
let presenceTracker = new PresenceTracker();

export function resetNetlifyApiTestStore(): void {
  testFallbackStore.clear();
  rateState = createApiRateState();
  presenceTracker = new PresenceTracker();
}

function getStoreForInvocation(context?: Partial<Context>): StateStore {
  if (hasNetlifyBlobsEnv()) {
    return createNetlifyBlobsStateStore(context);
  }
  return testFallbackStore;
}

export default async (req: Request, context?: Partial<Context>): Promise<Response> => {
  const store = getStoreForInvocation(context);
  const router = createApiRouter({
    store,
    isNetlify: true,
    persistRooms: true,
    rateState,
    presenceTracker,
  });
  return router.handleRequest(req, {
    clientIp: context?.ip,
  });
};

export const config: Config = {
  path: '/api/*',
};
