import { AsyncLocalStorage } from "node:async_hooks";
import { configureRequestInFlight, createRequestInFlight, type RequestInFlight } from "./request-inflight.ts";

const contexts = new AsyncLocalStorage<RequestInFlight>();
// Work outside an explicitly scoped Worker event must not reuse a prior event's promises.
configureRequestInFlight(() => contexts.getStore() ?? createRequestInFlight());

export function runWithRequestInFlight<T>(run: () => T): T {
  return contexts.run(createRequestInFlight(), run);
}
