const {
  IMPORT_TTL_MS,
  consumeExtensionImport,
  createExtensionImport,
  validateEvents,
} = require("../server/services/extension-imports.cjs");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

function sampleEvent(extra = {}) {
  return {
    capturedAt: "2026-06-02T12:00:00.000Z",
    sourceDomain: "127.0.0.1",
    category: "workspace",
    action: "product_view",
    productLabel: "product-w01",
    priceBand: "band-100-249",
    ...extra,
  };
}

async function testServiceWorker(workerSource) {
  const storage = {};
  const openedTabs = [];
  const postedRequests = [];
  let installedListener;
  let messageListener;
  const chrome = {
    runtime: {
      getURL(pathname) {
        return `chrome-extension://constella-test/${pathname}`;
      },
      onInstalled: { addListener(listener) { installedListener = listener; } },
      onMessage: { addListener(listener) { messageListener = listener; } },
    },
    storage: {
      local: {
        async get(defaults) {
          if (Array.isArray(defaults)) return Object.fromEntries(defaults.map((key) => [key, storage[key]]));
          return { ...defaults, ...storage };
        },
        async set(patch) {
          Object.assign(storage, patch);
        },
      },
    },
    tabs: {
      async create({ url }) {
        openedTabs.push(url);
      },
    },
  };
  const fetch = async (url, options) => {
    postedRequests.push({ url, options });
    return {
      ok: true,
      async json() {
        return { import: { importId: "ext_mock_transfer", eventCount: storage.events.length } };
      },
    };
  };
  vm.runInNewContext(workerSource, { chrome, console, fetch, URL });
  await installedListener();

  function send(message, sender = {}) {
    return new Promise((resolve) => {
      messageListener(message, sender, resolve);
    });
  }

  const sender = { tab: { url: "http://127.0.0.1:4173/demo-shop/" } };
  assert((await send({ type: "GET_STATE" })).state.captureEnabled === false, "service worker collection should start disabled");
  assert((await send({ type: "CAPTURE_EVENT", event: sampleEvent() }, sender)).ok === false, "disabled worker should not capture events");
  await send({ type: "SET_CAPTURE_ENABLED", enabled: true });
  assert((await send({ type: "CAPTURE_EVENT", event: sampleEvent() }, sender)).captured, "enabled worker should capture demo-shop events");
  assert((await send({ type: "CAPTURE_EVENT", event: sampleEvent() }, { tab: { url: "https://example.com/" } })).ok === false, "worker should reject other websites");
  const state = (await send({ type: "GET_STATE" })).state;
  assert(state.eventCount === 1 && state.categories.workspace === 1, "popup state should summarize local events");
  await send({ type: "EXPORT_EVENTS" });
  assert(storage.events.length === 0, "successful transfer should clear local events");
  assert(postedRequests[0].url.endsWith("/api/extension-imports"), "transfer should call the ephemeral import endpoint");
  assert(openedTabs.some((url) => url.includes("?extensionImport=ext_mock_transfer")), "transfer should open Constella with a one-time import code");
  await send({ type: "OPEN_CONNECTOR_SETTINGS" });
  assert(openedTabs.some((url) => url.endsWith("/settings.html")), "web app bridge should be able to open the extension settings panel");
}

async function main() {
  const extensionRoot = path.join(__dirname, "..", "extension");
  const manifest = JSON.parse(fs.readFileSync(path.join(extensionRoot, "manifest.json"), "utf8"));
  const workerSource = fs.readFileSync(path.join(extensionRoot, "service-worker.js"), "utf8");
  const popupSource = fs.readFileSync(path.join(extensionRoot, "popup.html"), "utf8");
  const settingsSource = fs.readFileSync(path.join(extensionRoot, "settings.html"), "utf8");
  const bridgeSource = fs.readFileSync(path.join(extensionRoot, "app-bridge.js"), "utf8");
  assert(manifest.manifest_version === 3, "connector should use Chrome Manifest V3");
  assert(manifest.content_scripts[0].matches.every((match) => match.includes("/demo-shop/")), "content script must stay scoped to demo shop paths");
  assert(manifest.content_scripts.some((entry) => entry.js.includes("app-bridge.js")), "web app bridge should be injected into Constella app pages");
  assert(workerSource.includes("captureEnabled: false"), "extension collection should default to disabled");
  assert(workerSource.includes("chrome.storage.local"), "extension events should remain in local Chrome storage before transfer");
  assert(popupSource.includes("Transfer to Constella"), "popup should expose explicit user-approved transfer");
  assert(popupSource.includes("Open connector settings"), "popup should expose the professional connector settings panel");
  assert(settingsSource.includes("Allowed capture sites"), "settings page should show the site allowlist");
  assert(settingsSource.includes("Never collected"), "settings page should show the privacy boundary");
  assert(bridgeSource.includes("CONSTELLA_OPEN_CONNECTOR_SETTINGS"), "bridge should support opening extension settings from the web app");
  await testServiceWorker(workerSource);

  const now = Date.parse("2026-06-02T12:00:00.000Z");
  const validation = validateEvents([sampleEvent()]);
  assert(validation.kind === "ok", "controlled demo-shop event should validate");

  const created = createExtensionImport({ events: [sampleEvent(), sampleEvent({ category: "audio", productLabel: "product-a03" })] }, now);
  assert(created.kind === "ok", "valid local extension events should create an import");
  assert(created.import.profileSource === "chrome-extension", "extension import should retain its source label");
  assert(created.import.eventCount === 2, "extension import should expose bounded event count");

  const consumed = consumeExtensionImport(created.import.importId, now + 1);
  assert(consumed.kind === "ok", "fresh extension import should be consumable");
  assert(consumed.analysis.profileSource === "chrome-extension", "analysis should identify Chrome connector source");
  assert(consumed.analysis.rowCount === 2, "analysis should profile transferred event count");
  assert(!JSON.stringify(consumed.analysis).includes("product-w01"), "analysis response must not return raw event rows");
  assert(consumeExtensionImport(created.import.importId, now + 2).kind === "missing", "extension import should be single-use");

  const invalid = createExtensionImport({ events: [sampleEvent({ sourceDomain: "example.com" })] }, now);
  assert(invalid.kind === "bad-request", "events outside the controlled demo shop should be rejected");

  const expiring = createExtensionImport({ events: [sampleEvent()] }, now);
  assert(expiring.kind === "ok", "expiring import setup should succeed");
  assert(consumeExtensionImport(expiring.import.importId, now + IMPORT_TTL_MS).kind === "expired", "expired import should be rejected");

  console.log(
    JSON.stringify(
      {
        ok: true,
        profileSource: consumed.analysis.profileSource,
        rowCount: consumed.analysis.rowCount,
        singleUse: true,
        expiresAfterMinutes: IMPORT_TTL_MS / 60_000,
      },
      null,
      2
    )
  );
}

main().catch((error) => {
  console.error(error.message);
  process.exit(1);
});
