const CONSTELLA_WEB_SOURCE = "constella-web";
const CONSTELLA_EXTENSION_SOURCE = "constella-extension";

function postToApp(message) {
  window.postMessage({ source: CONSTELLA_EXTENSION_SOURCE, ...message }, window.location.origin);
}

async function forwardToExtension(message) {
  try {
    const response = await chrome.runtime.sendMessage(message);
    postToApp({
      type: "CONSTELLA_CONNECTOR_RESULT",
      requestId: message.requestId,
      response,
    });
  } catch (error) {
    postToApp({
      type: "CONSTELLA_CONNECTOR_RESULT",
      requestId: message.requestId,
      response: {
        ok: false,
        error: error instanceof Error ? error.message : "Constella connector bridge failed.",
      },
    });
  }
}

window.addEventListener("message", (event) => {
  if (event.source !== window || event.origin !== window.location.origin) return;
  const message = event.data;
  if (!message || message.source !== CONSTELLA_WEB_SOURCE) return;

  if (message.type === "CONSTELLA_OPEN_CONNECTOR_SETTINGS") {
    void forwardToExtension({
      type: "OPEN_CONNECTOR_SETTINGS",
      requestId: message.requestId,
    });
  }

  if (message.type === "CONSTELLA_GET_CONNECTOR_STATE") {
    void forwardToExtension({
      type: "GET_STATE",
      requestId: message.requestId,
    });
  }
});

postToApp({ type: "CONSTELLA_CONNECTOR_BRIDGE_READY" });
