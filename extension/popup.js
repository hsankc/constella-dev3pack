const captureToggle = document.querySelector("#captureToggle");
const eventCount = document.querySelector("#eventCount");
const captureStatus = document.querySelector("#captureStatus");
const categoryList = document.querySelector("#categoryList");
const categoryEmpty = document.querySelector("#categoryEmpty");
const recentList = document.querySelector("#recentList");
const recentEmpty = document.querySelector("#recentEmpty");
const feedback = document.querySelector("#feedback");
const clearEvents = document.querySelector("#clearEvents");
const exportEvents = document.querySelector("#exportEvents");
const openSettings = document.querySelector("#openSettings");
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

function render(state) {
  captureToggle.checked = state.captureEnabled;
  eventCount.textContent = state.eventCount;
  captureStatus.textContent = state.captureEnabled ? "ON" : "OFF";
  categoryList.replaceChildren();
  recentList.replaceChildren();

  const categories = Object.entries(state.categories);
  categoryEmpty.hidden = categories.length > 0;
  for (const [category, count] of categories) categoryList.append(row("category", category, count));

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
  setFeedback(captureToggle.checked ? "Collection enabled for the controlled demo shop." : "Collection paused. Local events are still on this device.");
});

clearEvents.addEventListener("click", async () => {
  const response = await send("CLEAR_EVENTS");
  if (response?.state) render(response.state);
  setFeedback("Local shopping-interest events cleared.");
});

exportEvents.addEventListener("click", async () => {
  exportEvents.disabled = true;
  setFeedback("Preparing privacy review...");
  const response = await send("EXPORT_EVENTS");
  exportEvents.disabled = false;
  if (!response?.ok) {
    setFeedback(response?.error || "Transfer failed.");
    return;
  }
  await refresh();
  setFeedback(`${response.transferred} local events transferred. Opening Constella...`);
});

openSettings.addEventListener("click", async () => {
  await send("OPEN_CONNECTOR_SETTINGS");
  window.close();
});

openShop.addEventListener("click", async () => {
  await send("OPEN_DEMO_SHOP");
  window.close();
});

refresh().catch(() => setFeedback("Extension state could not be read."));
