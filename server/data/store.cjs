const { seedAuditLog, seedCapsules } = require("./seed.cjs");

let capsules = seedCapsules.map((capsule) => ({ ...capsule }));
let auditLog = seedAuditLog.map((event) => ({ ...event }));

function listCapsules() {
  return capsules.map((capsule) => ({ ...capsule }));
}

function listMarketplaceCapsules() {
  return listCapsules().filter((capsule) => capsule.status === "listed" || capsule.status === "paid");
}

function findCapsule(capsuleId) {
  const capsule = capsules.find((item) => item.id === capsuleId);
  return capsule ? { ...capsule } : null;
}

function upsertCapsule(capsule) {
  capsules = [capsule, ...capsules.filter((item) => item.id !== capsule.id)];
  return { ...capsule };
}

function updateCapsule(capsuleId, patch) {
  let updated = null;
  capsules = capsules.map((capsule) => {
    if (capsule.id !== capsuleId) return capsule;
    updated = { ...capsule, ...patch };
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
