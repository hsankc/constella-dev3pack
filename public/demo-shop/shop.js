const indicator = document.querySelector("#viewIndicator");
const sessionCount = document.querySelector("#sessionCount");
const cartCount = document.querySelector("#cartCount");
const cartTotal = document.querySelector("#cartTotal");
const cartSummary = document.querySelector("#cartSummary");
const products = Array.from(document.querySelectorAll("[data-constella-product]"));
const filterButtons = Array.from(document.querySelectorAll("[data-filter]"));

const viewedProducts = new Map();

function formatCurrency(value) {
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    maximumFractionDigits: 0,
  }).format(value);
}

function updateSessionSummary() {
  const count = viewedProducts.size;
  const total = Array.from(viewedProducts.values()).reduce((sum, product) => {
    return sum + Number(product.dataset.price || 0);
  }, 0);

  sessionCount.textContent = `${count} ${count === 1 ? "signal" : "signals"}`;
  cartCount.textContent = String(count);
  cartTotal.textContent = formatCurrency(total);
  cartSummary.textContent = count
    ? `${count} viewed item${count === 1 ? "" : "s"} prepared as local signals.`
    : "No items viewed yet.";
}

filterButtons.forEach((button) => {
  button.addEventListener("click", () => {
    const filter = button.dataset.filter;
    filterButtons.forEach((item) => item.classList.toggle("active", item === button));
    products.forEach((product) => {
      const visible = filter === "all" || product.dataset.category === filter;
      product.classList.toggle("hidden", !visible);
    });
  });
});

document.addEventListener("click", (event) => {
  const button = event.target.closest("[data-constella-capture]");
  const product = button?.closest("[data-constella-product]");
  if (!product) return;

  viewedProducts.set(product.dataset.productLabel, product);
  indicator.querySelector("strong").textContent = product.dataset.displayName;
  indicator.querySelector("span").textContent = `${product.dataset.category} / anonymous signal prepared`;
  indicator.classList.add("active");

  product.classList.add("captured");
  window.setTimeout(() => product.classList.remove("captured"), 650);

  updateSessionSummary();
});

updateSessionSummary();
