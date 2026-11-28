const crypto = require("node:crypto");
const { analyzeUpload } = require("./uploads.cjs");

const IMPORT_TTL_MS = 10 * 60 * 1000;
const MAX_IMPORT_EVENTS = 500;
const ALLOWED_SOURCE_DOMAINS = new Set(["127.0.0.1", "localhost"]);
const ALLOWED_ACTIONS = new Set(["product_view"]);
const fields = ["capturedAt", "sourceDomain", "category", "action", "productLabel", "priceBand"];
const imports = new Map();

function csvCell(value) {
  return `"${String(value).replace(/"/g, '""')}"`;
}

function eventsToCsv(events) {
  return [fields.join(","), ...events.map((event) => fields.map((field) => csvCell(event[field])).join(","))].join("\n");
}

function isText(value, maxLength) {
  return typeof value === "string" && value.trim().length > 0 && value.length <= maxLength;
}

function validateEvents(events) {
  if (!Array.isArray(events) || events.length === 0) {
    return { kind: "bad-request", message: "At least one locally captured shopping-interest event is required." };
  }
  if (events.length > MAX_IMPORT_EVENTS) {
    return { kind: "bad-request", message: `Extension imports are limited to ${MAX_IMPORT_EVENTS} events.` };
  }

  const normalized = [];
  for (const event of events) {
    if (!event || typeof event !== "object") {
      return { kind: "bad-request", message: "Each extension event must be an object." };
    }
    if (!isText(event.capturedAt, 40) || Number.isNaN(Date.parse(event.capturedAt))) {
      return { kind: "bad-request", message: "Each extension event requires a valid capturedAt timestamp." };
    }
    if (!ALLOWED_SOURCE_DOMAINS.has(event.sourceDomain)) {
      return { kind: "bad-request", message: "Extension events must originate from the controlled local demo shop." };
    }
    if (!ALLOWED_ACTIONS.has(event.action)) {
      return { kind: "bad-request", message: "Only product_view shopping-interest events are accepted." };
    }
    if (!isText(event.category, 48) || !/^[a-z0-9_-]+$/i.test(event.category)) {
      return { kind: "bad-request", message: "Each extension event requires a normalized category." };
    }
    if (!isText(event.productLabel, 64) || !/^[a-z0-9_-]+$/i.test(event.productLabel)) {
      return { kind: "bad-request", message: "Each extension event requires an anonymous productLabel." };
    }
    if (!isText(event.priceBand, 32) || !/^[a-z0-9_-]+$/i.test(event.priceBand)) {
      return { kind: "bad-request", message: "Each extension event requires a normalized priceBand." };
    }
    normalized.push({
      capturedAt: new Date(event.capturedAt).toISOString(),
      sourceDomain: event.sourceDomain,
      category: event.category.toLowerCase(),
      action: event.action,
      productLabel: event.productLabel.toLowerCase(),
      priceBand: event.priceBand.toLowerCase(),
    });
  }
  return { kind: "ok", events: normalized };
}

function removeExpiredImports(now = Date.now()) {
  for (const [importId, item] of imports.entries()) {
    if (item.expiresAtMs <= now) imports.delete(importId);
  }
}

function createExtensionImport(body, now = Date.now()) {
  removeExpiredImports(now);
  const validation = validateEvents(body?.events);
  if (validation.kind !== "ok") return validation;

  const csvText = eventsToCsv(validation.events);
  const { analysis } = analyzeUpload(
    { fileName: "chrome-shopping-interest.csv", csvText },
    {
      profileSource: "chrome-extension",
      auditAction: "Chrome extension privacy review executed",
      auditDetail: `${validation.events.length} normalized shopping-interest events profiled without storing raw rows or browser history.`,
    }
  );
  const importId = `ext_${crypto.randomBytes(12).toString("hex")}`;
  const expiresAtMs = now + IMPORT_TTL_MS;
  imports.set(importId, { analysis, expiresAtMs });

  return {
    kind: "ok",
    import: {
      importId,
      eventCount: validation.events.length,
      expiresAt: new Date(expiresAtMs).toISOString(),
      profileSource: analysis.profileSource,
    },
  };
}

function consumeExtensionImport(importId, now = Date.now()) {
  if (!isText(importId, 96)) return { kind: "missing" };
  const item = imports.get(importId);
  if (!item) {
    removeExpiredImports(now);
    return { kind: "missing" };
  }
  if (item.expiresAtMs <= now) {
    imports.delete(importId);
    removeExpiredImports(now);
    return { kind: "expired" };
  }
  imports.delete(importId);
  removeExpiredImports(now);
  return { kind: "ok", analysis: item.analysis };
}

module.exports = {
  IMPORT_TTL_MS,
  MAX_IMPORT_EVENTS,
  consumeExtensionImport,
  createExtensionImport,
  eventsToCsv,
  validateEvents,
};
