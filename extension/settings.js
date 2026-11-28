const captureToggle = document.querySelector("#captureToggle");
const captureStatus = document.querySelector("#captureStatus");
const eventCount = document.querySelector("#eventCount");
const apiTarget = document.querySelector("#apiTarget");
const queueLimit = document.querySelector("#queueLimit");
const allowedSites = document.querySelector("#allowedSites");
const fieldList = document.querySelector("#fieldList");
const excludedList = document.querySelector("#excludedList");
const categoryList = document.querySelector("#categoryList");
const categoryEmpty = document.querySelector("#categoryEmpty");
const recentList = document.querySelector("#recentList");
const recentEmpty = document.querySelector("#recentEmpty");
const feedback = document.querySelector("#feedback");
const refreshState = document.querySelector("#refreshState");
const clearEvents = document.querySelector("#clearEvents");
const exportEvents = document.querySelector("#exportEvents");
const openShop = document.querySelector("#openShop");

function setFeedback(message) {
  feedback.textContent = message || "";
}

function row(className, left, right) {
  const item = document.createElement("div");
  item.className = className;
  const label = document.createElement("span");
  label.textContent = left;
  const value = document.createElement("strong");
  value.textContent = right;
  item.append(label, value);
  return item;
}

function renderList(container, items, className) {
  container.replaceChildren();
  for (const item of items) {
    container.append(row(className, item.label, item.value));
  }
}

function render(state) {
  captureToggle.checked = state.captureEnabled;
  captureStatus.textContent = state.captureEnabled ? "On" : "Off";
  eventCount.textContent = String(state.eventCount);
  apiTarget.textContent = state.apiOrigin?.replace(/^https?:\/\//, "") || "127.0.0.1:8787";
  queueLimit.textContent = `limit ${state.maxLocalEvents || 500}`;

  renderList(
    allowedSites,
    (state.allowedSites || []).map((site) => ({ label: site.label, value: site.pattern })),
    "allowed-site"
  );
  renderList(
    fieldList,
    (state.dataFields || []).map((field) => ({ label: field, value: "allowed" })),
    "field"
  );
  renderList(
    excludedList,
    (state.excludedData || []).map((field) => ({ label: field, value: "blocked" })),
    "blocked"
  );

  categoryList.replaceChildren();
  const categories = Object.entries(state.categories || {});
  categoryEmpty.hidden = categories.length > 0;
  for (const [category, count] of categories) categoryList.append(row("category", category, String(count)));

  recentList.replaceChildren();
  recentEmpty.hidden = state.recentEvents.length > 0;
  for (const event of state.recentEvents) recentList.append(row("recent", event.productLabel, event.category));
}

async function send(type, extra = {}) {
  return chrome.runtime.sendMessage({ type, ...extra });
}

async function refresh() {
  const response = await send("GET_STATE");
  if (response?.state) render(response.state);
}

captureToggle.addEventListener("change", async () => {
  const response = await send("SET_CAPTURE_ENABLED", { enabled: captureToggle.checked });
  if (response?.state) render(response.state);
  setFeedback(captureToggle.checked ? "Collection enabled for the controlled site allowlist." : "Collection paused. Local queue remains on this device.");
});

refreshState.addEventListener("click", async () => {
  await refresh();
  setFeedback("Connector state refreshed.");
});

clearEvents.addEventListener("click", async () => {
  const response = await send("CLEAR_EVENTS");
  if (response?.state) render(response.state);
  setFeedback("Local shopping-interest queue cleared.");
});

openShop.addEventListener("click", async () => {
  await send("OPEN_DEMO_SHOP");
  setFeedback("Controlled capture site opened in a new tab.");
});

exportEvents.addEventListener("click", async () => {
  exportEvents.disabled = true;
  setFeedback("Preparing one-time import code...");
  const response = await send("EXPORT_EVENTS");
  exportEvents.disabled = false;
  if (!response?.ok) {
    setFeedback(response?.error || "Transfer failed.");
    return;
  }
  await refresh();
  setFeedback(`${response.transferred} local events transferred. Constella opened with the import code.`);
});

refresh().catch(() => setFeedback("Connector state could not be read."));
