// The public devnet RPC answers 429 under load. Retry those calls with a growing
// pause so one busy moment does not fail a registration, payment or grant.
const originalFetch = globalThis.fetch.bind(globalThis);

globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
  for (let attempt = 1; ; attempt++) {
    const response = await originalFetch(input, init);
    if (response.status !== 429 || attempt >= 8) return response;
    await new Promise((resolve) => setTimeout(resolve, Math.min(2_000 * attempt, 12_000)));
  }
}) as typeof fetch;
