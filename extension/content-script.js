function showCapturedToast(eventCount) {
  const previous = document.querySelector(".constella-capture-toast");
  if (previous) previous.remove();
  const toast = document.createElement("div");
  toast.className = "constella-capture-toast";
  toast.textContent = `Constella: interest recorded locally (${eventCount})`;
  Object.assign(toast.style, {
    position: "fixed",
    right: "20px",
    bottom: "20px",
    zIndex: "2147483647",
    padding: "12px 15px",
    border: "1px solid rgba(117, 220, 255, 0.55)",
    borderRadius: "12px",
    color: "#eaf8ff",
    background: "rgba(5, 23, 52, 0.96)",
    boxShadow: "0 16px 48px rgba(0, 0, 0, 0.28)",
    font: "700 13px/1.35 Arial, sans-serif",
  });
  document.body.appendChild(toast);
  window.setTimeout(() => toast.remove(), 2200);
}

document.addEventListener("click", async (event) => {
  const action = event.target.closest("[data-constella-capture]");
  const product = action?.closest("[data-constella-product]");
  if (!product) return;

  const response = await chrome.runtime.sendMessage({
    type: "CAPTURE_EVENT",
    event: {
      category: product.dataset.category,
      productLabel: product.dataset.productLabel,
      priceBand: product.dataset.priceBand,
    },
  });
  if (response?.captured) showCapturedToast(response.eventCount);
});
