const { seedAuditLog, seedCapsules } = require("./seed.cjs");

const db = require("./database.cjs");
let capsules = db.prepare("SELECT payload FROM capsules ORDER BY rowid DESC").all().map(row=>JSON.parse(row.payload));
const save = db.prepare("INSERT INTO capsules VALUES(?,?) ON CONFLICT(id) DO UPDATE SET payload=excluded.payload");
let auditLog = seedAuditLog.map((event) => ({ ...event }));

function listCapsules() {
  return capsules.map((capsule) => ({ ...capsule }));
}

function listMarketplaceCapsules() {
  return listCapsules().filter((capsule) => capsule.txHash && (capsule.status === "listed" || capsule.status === "paid"));
}

function findCapsule(capsuleId) {
  const capsule = capsules.find((item) => item.id === capsuleId);
  return capsule ? { ...capsule } : null;
}

function upsertCapsule(capsule) {
  save.run(capsule.id,JSON.stringify(capsule));
  capsules = [capsule, ...capsules.filter((item) => item.id !== capsule.id)];
  return { ...capsule };
}

function updateCapsule(capsuleId, patch) {
  let updated = null;
  capsules = capsules.map((capsule) => {
    if (capsule.id !== capsuleId) return capsule;
    updated = { ...capsule, ...patch };
    save.run(capsuleId,JSON.stringify(updated));
    return updated;
  });
  return updated ? { ...updated } : null;
}

function addAuditEvent(event) {
  auditLog = [event, ...auditLog].slice(0, 25);
  return { ...event };
}

function listAuditLog() {
  return auditLog.map((event) => ({ ...event }));
}

function nextCapsuleSequence() {
  return capsules.length + 1;
}

module.exports = {
  addAuditEvent,
  findCapsule,
  listAuditLog,
  listCapsules,
  listMarketplaceCapsules,
  nextCapsuleSequence,
  updateCapsule,
  upsertCapsule,
};
