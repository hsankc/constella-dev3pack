const db = require("./database.cjs");
const {seedAuditLog} = require("./seed.cjs");
let auditLog = [...seedAuditLog];
const save = db.prepare("INSERT INTO capsules VALUES(?,?) ON CONFLICT(id) DO UPDATE SET payload=excluded.payload");
function listCapsules() {
  return db.prepare("SELECT payload FROM capsules ORDER BY rowid DESC").all().map(row=>JSON.parse(row.payload));
}
function findCapsule(id) {
  const row = db.prepare("SELECT payload FROM capsules WHERE id=?").get(id);
  return row ? JSON.parse(row.payload) : null;
}
function upsertCapsule(capsule) {
  save.run(capsule.id,JSON.stringify(capsule));
  return capsule;
}
function updateCapsule(id,patch) {
  const capsule = findCapsule(id);
  if (!capsule) return null;
  return upsertCapsule({...capsule,...patch});
}
function addAuditEvent(event) {
  auditLog = [event,...auditLog].slice(0,25);
  return {...event};
}
function listMarketplaceCapsules() {
  return listCapsules().filter(c=>c.txHash && (c.status==="listed" || c.status==="paid"));
}
module.exports={addAuditEvent,findCapsule,listAuditLog:()=>auditLog.map(e=>({...e})),listCapsules,listMarketplaceCapsules,updateCapsule,upsertCapsule};
