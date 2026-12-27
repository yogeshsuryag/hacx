/** In-flight work belongs to a request; completed public caches live separately. */
export type RequestInFlight = {
  upstream: Map<string, Promise<unknown>>;
  links: Map<number, Promise<unknown>>;
};

export function createRequestInFlight(): RequestInFlight {
  return { upstream: new Map(), links: new Map() };
}

// Direct library callers (including Node tests) retain same-context deduplication.
// The Worker installs an accessor that never returns this process-wide fallback.
const fallback = createRequestInFlight();
let current: () => RequestInFlight = () => fallback;
export function configureRequestInFlight(accessor: () => RequestInFlight) { current = accessor; }
export function requestInFlight() { return current(); }
