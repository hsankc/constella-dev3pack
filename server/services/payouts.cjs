const { agentPolicy, service, anchor, solana } = require("../config.cjs");
const { findCapsule, listCapsules } = require("../data/store.cjs");
const { shortHash } = require("../utils/hash.cjs");

const CONTRIBUTOR_COHORTS = [
  { label: "Core dataset cohort", multiplier: 1.18, countShare: 0.34 },
  { label: "Quality booster cohort", multiplier: 1.08, countShare: 0.24 },
  { label: "Freshness cohort", multiplier: 0.98, countShare: 0.18 },
  { label: "Long-tail cohort", multiplier: 0.88, countShare: 0.16 },
  { label: "Audit reserve cohort", multiplier: 0.78, countShare: 0.08 },
];

function roundSol(value) {
  return Number(value.toFixed(2));
}

function saleAmountFor(capsule) {
  return Number(capsule.paymentAmount || capsule.price || 0);
}

function splitSale(saleAmount) {
  const contributorPool = roundSol((saleAmount * agentPolicy.payout.contributorPoolPercent) / 100);
  const protocolFee = roundSol((saleAmount * agentPolicy.payout.protocolFeePercent) / 100);
  const agentVerificationFee = roundSol(saleAmount - contributorPool - protocolFee);
  return {
    saleAmount: roundSol(saleAmount),
    contributorPool,
    protocolFee,
    agentVerificationFee,
  };
}

function scoreBase(capsule) {
  const quality = capsule.qualityScore * 0.38;
  const privacy = capsule.privacyScore * 0.32;
  const contributorScale = Math.min(12, Math.log10(Math.max(1, capsule.contributors)) * 5);
  const paidBonus = capsule.buyerAccess ? 6 : 2;
  return quality + privacy + contributorScale + paidBonus;
}

function buildContributorShares(capsule, split) {
  const base = scoreBase(capsule);
  const raw = CONTRIBUTOR_COHORTS.map((cohort, index) => {
    const cohortCount = Math.max(1, Math.round(capsule.contributors * cohort.countShare));
    const score = Number(Math.min(99, base * cohort.multiplier).toFixed(2));
    return {
      contributorId: shortHash("contrib", { capsuleId: capsule.id, index, label: cohort.label }, 10),
      label: cohort.label,
      contributorCount: cohortCount,
      contributionScore: score,
      scoreInputs: {
        qualityScore: capsule.qualityScore,
        privacyScore: capsule.privacyScore,
        cohortMultiplier: cohort.multiplier,
        paidAccessBonus: capsule.buyerAccess ? 6 : 2,
      },
    };
  });
  const scoreTotal = raw.reduce((sum, share) => sum + share.contributionScore, 0);
  let allocated = 0;
  return raw.map((share, index) => {
    const amount =
      index === raw.length - 1
        ? roundSol(split.contributorPool - allocated)
        : roundSol((split.contributorPool * share.contributionScore) / scoreTotal);
    allocated = roundSol(allocated + amount);
    return {
      ...share,
      payoutAmountSol: amount,
      payoutPercent: Number(((amount / Math.max(0.01, split.contributorPool)) * 100).toFixed(2)),
      status: "prepared",
    };
  });
}

function buildCollectiveCapsule(capsule) {
  const saleAmount = saleAmountFor(capsule);
  const revenueSplit = splitSale(saleAmount);
  const contributorShares = buildContributorShares(capsule, revenueSplit);
  const collectiveId = shortHash("collective", { capsuleId: capsule.id, contributors: capsule.contributors }, 12);
  const payoutEventId = shortHash("payout_evt", { collectiveId, saleAmount, phase: service.phase }, 12);
  return {
    collectiveId,
    capsuleId: capsule.id,
    title: capsule.title,
    category: capsule.category,
    status: capsule.buyerAccess ? "payable" : "forecast",
    contributorCount: capsule.contributors,
    qualityScore: capsule.qualityScore,
    privacyScore: capsule.privacyScore,
    saleAmountSol: revenueSplit.saleAmount,
    payoutPool: revenueSplit.contributorPool,
    revenueSplit,
    contributorShares,
    payoutEvent: {
      eventId: payoutEventId,
      contractEvent: "PayoutRecorded",
      registryContractId: anchor.registry.contractId,
      network: solana.network,
      txHash: capsule.accessTxHash || anchor.registry.sampleAccessTxHash,
      source: capsule.buyerAccess ? "paid-access" : "forecast-from-listing-price",
    },
    safeguards: [
      "Raw rows never enter payout scoring.",
      "Contributor identities are grouped into privacy-safe cohorts.",
      "Payout batch is prepared state; production transfer requires separate authorization.",
    ],
  };
}

function buildSummary(capsules) {
  const collectiveCapsules = capsules.map(buildCollectiveCapsule);
  const payoutPool = roundSol(collectiveCapsules.reduce((sum, item) => sum + item.payoutPool, 0));
  const saleVolumeSol = roundSol(collectiveCapsules.reduce((sum, item) => sum + item.saleAmountSol, 0));
  const contributorCount = collectiveCapsules.reduce((sum, item) => sum + item.contributorCount, 0);
  const eventId = shortHash("payout_evt", { payoutPool, saleVolumeSol, count: collectiveCapsules.length, phase: service.phase }, 12);
  const topContributors = collectiveCapsules
    .flatMap((item) =>
      item.contributorShares.map((share) => ({
        ...share,
        capsuleId: item.capsuleId,
        collectiveId: item.collectiveId,
      }))
    )
    .sort((a, b) => b.payoutAmountSol - a.payoutAmountSol)
    .slice(0, 8);

  return {
    prepared: true,
    phase: service.phase,
    eventId,
    batchId: shortHash("payout_batch", { eventId, payoutPool }, 12),
    batchStatus: "prepared",
    asset: "SOL",
    settlementNetwork: solana.network,
    payoutPool,
    saleVolumeSol,
    contributorCount,
    collectiveCount: collectiveCapsules.length,
    contributorPoolPercent: agentPolicy.payout.contributorPoolPercent,
    protocolFeePercent: agentPolicy.payout.protocolFeePercent,
    agentVerificationFeePercent: agentPolicy.payout.agentVerificationFeePercent,
    dailyCapSol: agentPolicy.payout.dailyCapSol,
    contractEvent: "PayoutRecorded",
    registryContractId: anchor.registry.contractId,
    collectiveCapsules,
    topContributors,
    payoutBatches: [
      {
        batchId: shortHash("batch", { eventId, payoutPool }, 12),
        eventId,
        status: "prepared",
        collectiveCount: collectiveCapsules.length,
        contributorCount,
        payoutPool,
        asset: "SOL",
        preparedAt: new Date().toISOString(),
      },
    ],
    safeguards: [
      "Payout scores use aggregate quality/privacy/contributor metrics only.",
      "Contributor cohorts are privacy-safe; raw identities are not exposed.",
      "Anchor PayoutRecorded remains the on-chain event anchor.",
    ],
  };
}

function getPayoutSummary() {
  return buildSummary(listCapsules());
}

function getCapsulePayout(capsuleId) {
  const capsule = findCapsule(capsuleId);
  if (!capsule) return null;
  return buildCollectiveCapsule(capsule);
}

module.exports = {
  getCapsulePayout,
  getPayoutSummary,
};
