const crypto = require("node:crypto");

function shortHash(prefix, payload, length = 16) {
  const value = typeof payload === "string" ? payload : JSON.stringify(payload);
  const digest = digestHex(prefix, value).slice(0, length);
  return `${prefix}_0x${digest}`;
}

function digestHex(prefix, payload) {
  const value = typeof payload === "string" ? payload : JSON.stringify(payload);
  return crypto.createHash("sha256").update(`${prefix}:${value}`).digest("hex");
}

function fullHash(prefix, payload) {
  return `${prefix}_0x${digestHex(prefix, payload)}`;
}

function nowTime() {
  return new Date().toLocaleTimeString("tr-TR", { hour: "2-digit", minute: "2-digit" });
}

module.exports = {
  digestHex,
  fullHash,
  nowTime,
  shortHash,
};
