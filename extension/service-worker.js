const DEFAULT_APP_ORIGIN = "http://127.0.0.1:5183";
const API_ORIGIN = "http://127.0.0.1:8797";
const MAX_LOCAL_EVENTS = 500;
const allowedSiteDefinitions = [
  { label: "Local preview", origin: "http://127.0.0.1:4183", pattern: "/demo-shop/*" },
  { label: "Localhost preview", origin: "http://localhost:4183", pattern: "/demo-shop/*" },
  { label: "Vite dev", origin: "http://127.0.0.1:5183", pattern: "/demo-shop/*" },
  { label: "Localhost dev", origin: "http://localhost:5183", pattern: "/demo-shop/*" },
];
const allowedShopOrigins = new Set(allowedSiteDefinitions.map((site) => site.origin));
const dataFields = ["capturedAt", "sourceDomain", "category", "action", "productLabel", "priceBand"];
const excludedData = ["passwords", "cookies", "form contents", "card data", "usernames", "full URLs"];

async function readState() {
  const stored = await chrome.storage.local.get({
    captureEnabled: false,
    events: [],
    lastShopOrigin: DEFAULT_APP_ORIGIN,
  });
  return {
    captureEnabled: stored.captureEnabled === true,
    events: Array.isArray(stored.events) ? stored.events : [],
    lastShopOrigin: typeof stored.lastShopOrigin === "string" ? stored.lastShopOrigin : DEFAULT_APP_ORIGIN,
  };
}

function asShopUrl(value) {
  try {
    const url = new URL(value);
    if (!allowedShopOrigins.has(url.origin) || !url.pathname.startsWith("/demo-shop/")) return null;
    return url;
  } catch {
    return null;
  }
}

function normalizeToken(value, maxLength) {
  if (typeof value !== "string") return null;
  const normalized = value.trim().toLowerCase();
  if (!normalized || normalized.length > maxLength || !/^[a-z0-9_-]+$/.test(normalized)) return null;
  return normalized;
}

function summarize(state) {
  const categories = {};
  for (const event of state.events) {
    categories[event.category] = (categories[event.category] || 0) + 1;
  }
  return {
    captureEnabled: state.captureEnabled,
    eventCount: state.events.length,
    categories,
    recentEvents: state.events.slice(-5).reverse(),
    allowedSites: allowedSiteDefinitions,
    apiOrigin: API_ORIGIN,
    appOrigin: DEFAULT_APP_ORIGIN,
    dataFields,
    excludedData,
    maxLocalEvents: MAX_LOCAL_EVENTS,
  };
}

async function captureEvent(message, sender) {
  const shopUrl = asShopUrl(sender.tab?.url || sender.url || "");
  if (!shopUrl) return { ok: false, error: "Events are accepted only from the controlled Constella demo shop." };

  const state = await readState();
  if (!state.captureEnabled) return { ok: false, error: "Collection is disabled." };

  const category = normalizeToken(message.event?.category, 48);
  const productLabel = normalizeToken(message.event?.productLabel, 64);
  const priceBand = normalizeToken(message.event?.priceBand, 32);
  if (!category || !productLabel || !priceBand) {
    return { ok: false, error: "The product metadata is incomplete." };
  }

  const event = {
    capturedAt: new Date().toISOString(),
    sourceDomain: shopUrl.hostname,
    category,
    action: "product_view",
    productLabel,
    priceBand,
  };
  const events = [...state.events, event].slice(-MAX_LOCAL_EVENTS);
  await chrome.storage.local.set({ events, lastShopOrigin: shopUrl.origin });
  return { ok: true, captured: true, eventCount: events.length };
}

async function exportEvents() {
  const state = await readState();
  if (!state.events.length) return { ok: false, error: "Collect at least one shopping-interest event before transfer." };

  const response = await fetch(`${API_ORIGIN}/api/extension-imports`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-Constella-Client": "chrome-extension",
    },
    body: JSON.stringify({ events: state.events }),
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok || !payload.import?.importId) {
    return { ok: false, error: payload.error?.message || "Constella API rejected the local transfer." };
  }

  await chrome.storage.local.set({ events: [] });
  const appOrigin = allowedShopOrigins.has(state.lastShopOrigin) ? state.lastShopOrigin : DEFAULT_APP_ORIGIN;
  const appUrl = new URL("/", appOrigin);
  appUrl.searchParams.set("extensionImport", payload.import.importId);
  await chrome.tabs.create({ url: appUrl.toString() });
  return { ok: true, transferred: payload.import.eventCount };
}

async function handleMessage(message, sender) {
  if (message?.type === "GET_STATE") return { ok: true, state: summarize(await readState()) };
  if (message?.type === "SET_CAPTURE_ENABLED") {
    await chrome.storage.local.set({ captureEnabled: Boolean(message.enabled) });
    return { ok: true, state: summarize(await readState()) };
  }
  if (message?.type === "CLEAR_EVENTS") {
    await chrome.storage.local.set({ events: [] });
    return { ok: true, state: summarize(await readState()) };
  }
  if (message?.type === "CAPTURE_EVENT") return captureEvent(message, sender);
  if (message?.type === "EXPORT_EVENTS") return exportEvents();
  if (message?.type === "OPEN_CONNECTOR_SETTINGS") {
    await chrome.tabs.create({ url: chrome.runtime.getURL("settings.html") });
    return { ok: true };
  }
  if (message?.type === "OPEN_DEMO_SHOP") {
    const state = await readState();
    const appOrigin = allowedShopOrigins.has(state.lastShopOrigin) ? state.lastShopOrigin : DEFAULT_APP_ORIGIN;
    await chrome.tabs.create({ url: `${appOrigin}/demo-shop/` });
    return { ok: true };
  }
  return { ok: false, error: "Unknown Constella extension message." };
}

chrome.runtime.onInstalled.addListener(async () => {
  const stored = await chrome.storage.local.get(["captureEnabled", "events", "lastShopOrigin"]);
  await chrome.storage.local.set({
    captureEnabled: typeof stored.captureEnabled === "boolean" ? stored.captureEnabled : false,
    events: Array.isArray(stored.events) ? stored.events : [],
    lastShopOrigin: stored.lastShopOrigin || DEFAULT_APP_ORIGIN,
  });
});

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  handleMessage(message, sender)
    .then(sendResponse)
    .catch((error) => sendResponse({ ok: false, error: error instanceof Error ? error.message : "Extension action failed." }));
  return true;
});
