const { agentPolicy, allowedAgentActions } = require("../config.cjs");
const { addAuditEvent, findCapsule, listAuditLog, updateCapsule } = require("../data/store.cjs");
const { nowTime, shortHash } = require("../utils/hash.cjs");
const { getPayoutSummary } = require("./payouts.cjs");

const actionLabels = {
  access_grant: "Access grant verified",
  listing_prepare: "Capsule listing prepared",
  payout_batch: "Payout batch prepared",
  price_recommendation: "Price recommendation applied",
  privacy_review: "Privacy review executed",
};

const actionAgents = {
  access_grant: "Payment Agent",
  listing_prepare: "Privacy Agent",
  payout_batch: "Payout Agent",
  price_recommendation: "Privacy Agent",
  privacy_review: "Privacy Agent",
};

function getAgentPolicies() {
  return {
    policy: agentPolicy,
    allowedActions: allowedAgentActions,
  };
}

function normalizeActionType(body) {
  if (body.actionType) return body.actionType;
  const action = String(body.action || "").toLowerCase();
  if (action.includes("payout")) return "payout_batch";
  if (action.includes("access")) return "access_grant";
  if (action.includes("listing") || action.includes("capsule")) return "listing_prepare";
  if (action.includes("price")) return "price_recommendation";
  if (action.includes("privacy") || action.includes("pii")) return "privacy_review";
  return "privacy_review";
}

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

function confidenceFromCapsule(capsule) {
  return Number(((capsule.qualityScore + capsule.privacyScore) / 200).toFixed(2));
}

function policySafeguards(extra = []) {
  return [...agentPolicy.safeguards.slice(0, 4), ...extra];
}

function buildDecision({ confidence, reasons, safeguards, stateChanges, status }) {
  return {
    status,
    confidence,
    reasons,
    safeguards,
    stateChanges,
  };
}

function addAgentEvent({ actionType, agent, decision, detail, status }) {
  const event = {
    id: `EVT-API-${Date.now()}-${shortHash("agent", { actionType, detail, time: Date.now() }, 6).slice(-6)}`,
    agent,
    action: actionLabels[actionType],
    status,
    detail,
    time: nowTime(),
    actionType,
    decisionStatus: decision.status,
    safeguards: decision.safeguards,
    stateChanges: decision.stateChanges,
  };
  addAuditEvent(event);
  return event;
}

function missingCapsule(actionType) {
  return {
    kind: "bad-request",
    actionType,
    message: "capsuleId is required for stateful agent actions.",
  };
}

function blockedResult({ actionType, agent, capsule, detail, reasons, safeguards, stateChanges = [] }) {
  const decision = buildDecision({
    status: "blocked",
    confidence: capsule ? confidenceFromCapsule(capsule) : 0,
    reasons,
    safeguards,
    stateChanges,
  });
  const event = addAgentEvent({
    actionType,
    agent,
    decision,
    detail,
    status: "blocked",
  });
  return {
    kind: "blocked",
    actionType,
    decision,
    event,
    auditLog: listAuditLog(),
    capsule,
  };
}

function runPrivacyReview({ actionType, agent, capsule }) {
  const sealed = capsule.privacy?.selectiveDisclosure?.sealed || [];
  const riskLevel = capsule.privacyScore >= 95 ? "low" : capsule.privacyScore >= 90 ? "medium" : "owner_review_required";
  const stateChanges = [
    "agentPrivacyReviewedAt",
    "agentRiskLevel",
    "agentGuardrails",
  ];
  const patch = {
    agentPrivacyReviewedAt: new Date().toISOString(),
    agentRiskLevel: riskLevel,
    agentGuardrails: policySafeguards(["Selective disclosure map was checked."]),
    agentLastAction: actionType,
  };
  const updated = updateCapsule(capsule.id, patch) || { ...capsule, ...patch };
  const decision = buildDecision({
    status: riskLevel === "owner_review_required" ? "owner_review_required" : "approved",
    confidence: confidenceFromCapsule(updated),
    reasons: [
      `${updated.privacyScore}% privacy score was evaluated against the ${agentPolicy.privacy.minimumListingPrivacyScore}% listing threshold.`,
      `${sealed.length} privacy fields remain sealed from buyer/API responses.`,
      "Raw rows and direct PII remain outside the action payload.",
    ],
    safeguards: policySafeguards(["Salt and nullifier preimages stay sealed."]),
    stateChanges,
  });
  const event = addAgentEvent({
    actionType,
    agent,
    decision,
    detail: `${updated.id} privacy review completed; risk level ${riskLevel}; raw-data access denied.`,
    status: "executed",
  });
  return {
    kind: "ok",
    actionType,
    decision,
    event,
    auditLog: listAuditLog(),
    capsule: updated,
  };
}

function computeRecommendedPrice(capsule) {
  const qualityLift = clamp((capsule.qualityScore - 85) * 0.6, -8, 10);
  const privacyLift = clamp((capsule.privacyScore - 90) * 0.7, -6, 10);
  const scaleLift = clamp(Math.log10(Math.max(1, capsule.contributors)) * 2, 0, 6);
  return clamp(
    Math.round(capsule.price * 1000 + qualityLift + privacyLift + scaleLift) / 1000,
    agentPolicy.pricing.minSol,
    agentPolicy.pricing.maxSol
  );
}

function runPriceRecommendation({ actionType, agent, body, capsule }) {
  if (capsule.txHash && body.apply) body = { ...body, apply: false };
  const recommended = computeRecommendedPrice(capsule);
  const low = clamp(Math.floor(recommended * 880) / 1000, agentPolicy.pricing.minSol, agentPolicy.pricing.maxSol);
  const high = clamp(Math.ceil(recommended * 1120) / 1000, agentPolicy.pricing.minSol, agentPolicy.pricing.maxSol);
  const deltaPercent = capsule.price > 0 ? Math.abs(((recommended - capsule.price) / capsule.price) * 100) : 100;

  if (body.apply === true && deltaPercent > agentPolicy.pricing.maxAutomaticDeltaPercent) {
    return blockedResult({
      actionType,
      agent,
      capsule,
      detail: `${capsule.id} price update blocked because automatic delta would be ${deltaPercent.toFixed(1)}%.`,
      reasons: [`Automatic price delta ${deltaPercent.toFixed(1)}% exceeds ${agentPolicy.pricing.maxAutomaticDeltaPercent}%.`],
      safeguards: policySafeguards(["Owner approval is required for a larger price move."]),
    });
  }

  const patch = {
    agentSuggestedPrice: recommended,
    agentPriceRange: [low, high],
    agentPricingRationale: "quality + privacy + contributor scale, bounded by policy",
    agentLastAction: actionType,
  };
  const stateChanges = ["agentSuggestedPrice", "agentPriceRange", "agentPricingRationale"];
  if (body.apply === true) {
    patch.price = recommended;
    stateChanges.push("price");
  }
  const updated = updateCapsule(capsule.id, patch) || { ...capsule, ...patch };
  const decision = buildDecision({
    status: body.apply === true ? "executed" : "prepared",
    confidence: confidenceFromCapsule(updated),
    reasons: [
      `Recommended ${recommended} SOL from quality ${capsule.qualityScore}, privacy ${capsule.privacyScore}, contributors ${capsule.contributors}.`,
      `Allowed range is ${low}-${high} SOL; payment asset stays native SOL.`,
    ],
    safeguards: policySafeguards(["Price cannot move outside policy min/max or automatic delta cap."]),
    stateChanges,
  });
  const event = addAgentEvent({
    actionType,
    agent,
    decision,
    detail: `${updated.id} price recommendation ${recommended} SOL prepared${body.apply === true ? " and applied" : ""}.`,
    status: body.apply === true ? "executed" : "prepared",
  });
  return {
    kind: "ok",
    actionType,
    decision,
    event,
    auditLog: listAuditLog(),
    capsule: updated,
  };
}

function runListingPrepare({ actionType, agent, capsule }) {
  if (capsule.privacyScore < agentPolicy.privacy.minimumListingPrivacyScore) {
    return blockedResult({
      actionType,
      agent,
      capsule,
      detail: `${capsule.id} listing blocked by privacy score.`,
      reasons: [`Privacy score ${capsule.privacyScore}% is below ${agentPolicy.privacy.minimumListingPrivacyScore}%.`],
      safeguards: policySafeguards(["Capsules below threshold require owner remediation."]),
    });
  }

  if (capsule.qualityScore < agentPolicy.privacy.minimumQualityScore) {
    return blockedResult({
      actionType,
      agent,
      capsule,
      detail: `${capsule.id} listing blocked by quality score.`,
      reasons: [`Quality score ${capsule.qualityScore}% is below ${agentPolicy.privacy.minimumQualityScore}%.`],
      safeguards: policySafeguards(["Low-quality capsules cannot be auto-listed."]),
    });
  }

  const patch = {
    status: capsule.status === "paid" ? "paid" : capsule.txHash ? "listed" : "draft",
    agentListingPreparedAt: new Date().toISOString(),
    agentListingPolicy: "privacy-score + quality-score + no-raw-data",
    agentLastAction: actionType,
  };
  const updated = updateCapsule(capsule.id, patch) || { ...capsule, ...patch };
  const decision = buildDecision({
    status: "executed",
    confidence: confidenceFromCapsule(updated),
    reasons: [
      `${updated.privacyScore}% privacy and ${updated.qualityScore}% quality satisfy listing policy.`,
      "Buyer will only see licensed report metadata until x402 payment is verified.",
    ],
    safeguards: policySafeguards(["Listing does not expose raw rows."]),
    stateChanges: ["status", "agentListingPreparedAt", "agentListingPolicy"],
  });
  const event = addAgentEvent({
    actionType,
    agent,
    decision,
    detail: `${updated.id} listing state prepared under no-raw-data and SOL payment safeguards.`,
    status: "executed",
  });
  return {
    kind: "ok",
    actionType,
    decision,
    event,
    auditLog: listAuditLog(),
    capsule: updated,
  };
}

function runAccessGrant({ actionType, agent, capsule }) {
  if (!capsule.buyerAccess || capsule.status !== "paid" || !capsule.accessTxHash) {
    return blockedResult({
      actionType,
      agent,
      capsule,
      detail: `${capsule.id} access grant blocked until native SOL x402 payment is verified.`,
      reasons: ["Paid state, buyer identity, and access tx hash are required before agent can confirm access."],
      safeguards: policySafeguards(["No report access before payment verification."]),
    });
  }

  const patch = {
    agentAccessGrantPreparedAt: new Date().toISOString(),
    agentAccessPolicy: "paid-state + tx-hash + raw-data-denied",
    agentLastAction: actionType,
  };
  const updated = updateCapsule(capsule.id, patch) || { ...capsule, ...patch };
  const decision = buildDecision({
    status: "executed",
    confidence: confidenceFromCapsule(updated),
    reasons: [
      `Paid access already exists for buyer ${updated.accessBuyer}.`,
      `Payment proof ${updated.accessTxHash} is linked to the report endpoint.`,
      "The grant only opens aggregate insight; raw rows remain not_disclosed.",
    ],
    safeguards: policySafeguards(["Access grant is confirmation of verified payment, not a bypass."]),
    stateChanges: ["agentAccessGrantPreparedAt", "agentAccessPolicy"],
  });
  const event = addAgentEvent({
    actionType,
    agent,
    decision,
    detail: `${updated.id} access grant confirmed after SOL payment verification; raw data remains sealed.`,
    status: "executed",
  });
  return {
    kind: "ok",
    actionType,
    decision,
    event,
    auditLog: listAuditLog(),
    capsule: updated,
  };
}

function runPayoutBatch({ actionType, agent, capsule }) {
  const summary = getPayoutSummary();
  if (summary.payoutPool > agentPolicy.payout.dailyCapSol) {
    return blockedResult({
      actionType,
      agent,
      capsule,
      detail: `Payout batch blocked because ${summary.payoutPool} SOL exceeds daily policy cap.`,
      reasons: [`Payout pool ${summary.payoutPool} SOL exceeds ${agentPolicy.payout.dailyCapSol} SOL daily cap.`],
      safeguards: policySafeguards(["Human approval required for larger payout batches."]),
    });
  }

  let updated = capsule;
  const stateChanges = ["payoutSummary", "auditLog"];
  if (capsule) {
    const patch = {
      agentPayoutBatchId: summary.eventId,
      agentPayoutPreparedAt: new Date().toISOString(),
      agentLastAction: actionType,
    };
    updated = updateCapsule(capsule.id, patch) || { ...capsule, ...patch };
    stateChanges.push("agentPayoutBatchId", "agentPayoutPreparedAt");
  }

  const decision = buildDecision({
    status: "prepared",
    confidence: capsule ? confidenceFromCapsule(capsule) : 0.91,
    reasons: [
      `${summary.payoutPool.toFixed(2)} SOL payout pool is below the ${agentPolicy.payout.dailyCapSol} SOL cap.`,
      `${summary.contributorPoolPercent}% contributor pool, ${summary.protocolFeePercent}% protocol fee, ${summary.agentVerificationFeePercent}% agent fee.`,
    ],
    safeguards: policySafeguards(["Batch preparation records intent; production transfer remains separately authorized."]),
    stateChanges,
  });
  const event = addAgentEvent({
    actionType,
    agent,
    decision,
    detail: `Payout batch ${summary.eventId} prepared for ${summary.payoutPool.toFixed(2)} SOL total pool.`,
    status: "prepared",
  });
  return {
    kind: "ok",
    actionType,
    decision,
    event,
    auditLog: listAuditLog(),
    capsule: updated,
    payoutSummary: summary,
  };
}

function executeAgentAction(agentId, body = {}) {
  const actionType = normalizeActionType(body);
  if (!allowedAgentActions.includes(actionType)) {
    return {
      kind: "forbidden",
      actionType,
    };
  }

  const capsuleId = body.capsuleId;
  const agent = body.agent || actionAgents[actionType] || "Privacy Agent";
  const needsCapsule = actionType !== "payout_batch" || Boolean(capsuleId);
  if (needsCapsule && !capsuleId) {
    return missingCapsule(actionType);
  }

  const capsule = capsuleId ? findCapsule(capsuleId) : null;
  if (capsuleId && !capsule) {
    return {
      kind: "missing",
      actionType,
    };
  }

  if (actionType === "privacy_review") return runPrivacyReview({ actionType, agent, capsule });
  if (actionType === "price_recommendation") return runPriceRecommendation({ actionType, agent, body, capsule });
  if (actionType === "listing_prepare") return runListingPrepare({ actionType, agent, capsule });
  if (actionType === "access_grant") return runAccessGrant({ actionType, agent, capsule });
  if (actionType === "payout_batch") return runPayoutBatch({ actionType, agent, capsule });

  return {
    kind: "forbidden",
    actionType,
  };
}

module.exports = {
  executeAgentAction,
  getAgentPolicies,
};
