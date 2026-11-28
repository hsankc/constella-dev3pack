const { demoWallet } = require("../data/seed.cjs");
const { addAuditEvent, listCapsules, listMarketplaceCapsules, upsertCapsule } = require("../data/store.cjs");
const { createCapsulePrivacyState } = require("./privacy.cjs");
const {randomUUID} = require("node:crypto");
const {findCapsule,updateCapsule} = require("../data/store.cjs");
const { fullHash, nowTime } = require("../utils/hash.cjs");

function makeCapsule({ analysis, wallet = demoWallet }) {
  if (!analysis) {
    throw new Error("A completed privacy analysis is required before capsule creation.");
  }
  const id = "CAP-"+randomUUID();
  const base = {
    id,
    wallet,
    analysis,
    phase: "solana-devnet",
  };
  const privacy = createCapsulePrivacyState({
    analysis,
    capsuleId: id,
  });

  return {
    id,
    title: "Owner shopping-interest capsule",
    category: "Behavior analytics",
    owner: wallet,
    status: "draft",
    price: analysis.suggestedPrice,
    qualityScore: analysis.qualityScore,
    privacyScore: analysis.privacyScore,
    modelReview: analysis.modelReview,
    contributors: 1,
    commitment: privacy.commitment,
    metadataHash: fullHash("meta", { ...base, kind: "metadata" }),
    licenseHash: fullHash("lic", { ...base, kind: "license" }),
    txHash: "",
    createdAt: new Date().toISOString().slice(0, 10),
    buyerAccess: false,
    payoutPool: Number((analysis.suggestedPrice * 0.85).toFixed(9)),
    privacy,
  };
}

function createCapsule(body) {
  const capsule = makeCapsule({
    analysis: require("./uploads.cjs").findReview(body.analysis?.commitmentPreview),
    wallet: body.wallet || demoWallet,
  });
  if (!Number.isFinite(capsule.price) || capsule.price <= 0) throw new Error("Invalid capsule price");
  return upsertCapsule(capsule);
}

async function confirmCapsule(id,signature) {
  const capsule = findCapsule(id);
  if (!capsule) throw new Error("Draft not found");
  if (capsule.txHash) {
    if (capsule.txHash !== signature) throw new Error("Draft already registered");
    return capsule;
  }
  const chain = await import("./chain.ts");
  await chain.confirmRegistration(capsule,signature);
  return publish(capsule,signature);
}
function publish(capsule,txHash) {
  const chainAnchor = {mode:"submitted",network:"devnet",txHash,explorerUrl:"https://explorer.solana.com/tx/"+txHash+"?cluster=devnet"};
  addAuditEvent({id:"EVT-"+randomUUID(),agent:"Privacy Agent",action:"Capsule registered",status:"executed",detail:capsule.id,time:nowTime()});
  return updateCapsule(capsule.id,{chainAnchor,txHash,status:"listed"});
}
module.exports = { createCapsule, confirmCapsule, publish, listCapsules, listMarketplaceCapsules };
