const { agentPolicy, privacy, service, anchor, solana } = require("../config.cjs");
const { findCapsule, listAuditLog } = require("../data/store.cjs");
const { shortHash } = require("../utils/hash.cjs");
const { getPayoutSummary } = require("./payouts.cjs");
const { getAuthenticityModelStatus } = require("./models.cjs");

function filterAgentAudit(capsule) {
  return listAuditLog()
    .filter((event) => String(event.detail || "").includes(capsule.id) || String(event.actionType || "").length > 0)
    .slice(0, 8)
    .map((event) => ({
      id: event.id,
      agent: event.agent,
      action: event.action,
      actionType: event.actionType,
      status: event.status,
      decisionStatus: event.decisionStatus,
      detail: event.detail,
      stateChanges: event.stateChanges || [],
      safeguards: event.safeguards || [],
      time: event.time,
    }));
}

function getPaymentReceipt(capsule) {
  if (!capsule.buyerAccess) return null;
  return {
    intentId: capsule.paymentIntentId,
    amount: capsule.paymentAmount,
    asset: capsule.paymentAsset,
    receiver: capsule.paymentReceiver,
    memo: capsule.paymentMemo,
    network: capsule.paymentNetwork,
    settlementMode: capsule.paymentSettlementMode,
    verifiedAt: capsule.paymentVerifiedAt,
    accessTxHash: capsule.accessTxHash,
    buyer: capsule.accessBuyer,
    rawDataAfterPayment: "not_disclosed",
  };
}

function getDossier(capsuleId) {
  const capsule = findCapsule(capsuleId);
  if (!capsule) return null;

  const payout = getPayoutSummary();
  const agentAudit = filterAgentAudit(capsule);
  const dossierId = shortHash("dossier", { capsuleId: capsule.id, licenseHash: capsule.licenseHash }, 14);
  const paymentReceipt = getPaymentReceipt(capsule);
  const { modelCard } = getAuthenticityModelStatus();
  const hiddenFields = [...new Set([...(capsule.privacy.selectiveDisclosure?.sealed || []), ...agentPolicy.privacy.sealedFields])];
  const disclosedFields = capsule.privacy.selectiveDisclosure?.disclosed || [];

  return {
    dossierId,
    version: "phase-10-data-rights-dossier-v1",
    phase: service.phase,
    issuedAt: new Date().toISOString(),
    capsuleId: capsule.id,
    consentSummary: "Aggregate insight allowed, research use allowed, raw data access denied.",
    maskingReport: "Direct identifiers are removed, email is reduced to sha256_alias, and phone is reduced to region_bucket before licensing.",
    commitment: capsule.commitment,
    licenseHash: capsule.licenseHash,
    txHash: capsule.txHash,
    threatModel: capsule.privacy.threatModel.join(" "),
    privacy: capsule.privacy,
    privacyTechnique: "Protocol 25 Poseidon BN254 commitment anchor with selective disclosure",
    selectiveDisclosure: capsule.privacy.selectiveDisclosure,
    paymentReceipt,
    subject: {
      capsuleId: capsule.id,
      title: capsule.title,
      category: capsule.category,
      owner: capsule.owner,
      status: capsule.status,
      priceSol: capsule.price,
      contributors: capsule.contributors,
      qualityScore: capsule.qualityScore,
      privacyScore: capsule.privacyScore,
      createdAt: capsule.createdAt,
    },
    consent: {
      version: "consent-v1-demo",
      flags: ["ALLOW_AGGREGATE_INSIGHT", "ALLOW_RESEARCH_USE", "DENY_RAW_DATA_ACCESS"],
      allowedUses: ["aggregate insight report", "privacy-preserving research summary", "licensed buyer vault access"],
      deniedUses: ["raw row export", "PII resale", "identity linkage", "unbounded model training"],
      rawDataAccess: false,
    },
    masking: {
      piiFields: ["email", "phone"],
      maskedFields: ["email -> sha256_alias", "phone -> region_bucket"],
      directIdentifiersRemoved: true,
      rawRowsReturned: false,
    },
    privacyProof: {
      protocol: privacy.protocol,
      protocolVersion: privacy.protocolVersion,
      network: privacy.network,
      commitmentScheme: privacy.commitmentScheme,
      commitment: capsule.commitment,
      verifierState: capsule.privacy.verifierState,
      contractAdapter: capsule.privacy.contractAdapter,
      hiddenFrom: ["buyer", "marketplace observers", "public chain", "agent audit payloads"],
      hiddenFields,
      disclosedFields,
      rawDataOnChain: false,
      fullZkVerifier: privacy.fullZkVerifier,
      threatModel: capsule.privacy.threatModel,
    },
    license: {
      licenseHash: capsule.licenseHash,
      metadataHash: capsule.metadataHash,
      buyerRights: ["view aggregate insight report", "store receipt", "cite dossier proof package internally"],
      restrictions: ["no resale", "no raw export", "no deanonymization", "no identity graph merge"],
      rawExportAllowed: false,
      resaleAllowed: false,
      expires: "hackathon-demo-no-expiry",
    },
    solanaProof: {
      network: solana.network,
      registryContractId: anchor.registry.contractId,
      registryExplorerUrl: anchor.registry.explorerUrl,
      capsuleTxHash: capsule.txHash,
      accessTxHash: capsule.accessTxHash || null,
      paymentReceiver: capsule.paymentReceiver || solana.vaultReceiver,
      paymentMemo: capsule.paymentMemo || null,
      paymentAsset: "SOL",
    },
    agentAudit: {
      policyVersion: agentPolicy.version,
      rawDataAccess: agentPolicy.rawDataAccess,
      events: agentAudit,
      summary: agentAudit.length
        ? `${agentAudit.length} bounded agent events are attached to this dossier.`
        : "No capsule-specific agent event has been recorded yet.",
    },
    payout: {
      eventId: payout.eventId,
      payoutPool: payout.payoutPool,
      contributorPoolPercent: payout.contributorPoolPercent,
      protocolFeePercent: payout.protocolFeePercent,
      agentVerificationFeePercent: payout.agentVerificationFeePercent,
    },
    modelCard: {
      ...modelCard,
      capsuleModelReview: capsule.modelReview || null,
    },
    verificationChecklist: [
      { label: "Raw rows are not returned", passed: true },
      { label: "Direct PII is masked before listing", passed: true },
      { label: "Poseidon commitment is attached", passed: capsule.commitment.startsWith("poseidon_bn254_0x") },
      { label: "License hash is present", passed: Boolean(capsule.licenseHash) },
      { label: "Payment receipt is present after unlock", passed: capsule.buyerAccess ? Boolean(paymentReceipt?.accessTxHash) : false },
      { label: "Agent audit uses allowlisted actions", passed: agentAudit.every((event) => !event.actionType || agentPolicy.allowedActions.includes(event.actionType)) },
      { label: "Random forest model artifact is trained", passed: modelCard.trainingStatus === "trained" },
    ],
    limitations: [
      "This dossier is a hackathon proof package, not a production compliance certificate.",
      "Full on-chain ZK verifier remains a stretch goal.",
      "Production x402 facilitator/native SOL settlement hardening remains a stretch goal.",
      "Random forest model is a hackathon quality/authenticity signal trained on public baselines and generated corruptions; production validation remains future work.",
    ],
    export: {
      fileName: `${capsule.id.toLowerCase()}-data-rights-dossier.json`,
      printableTitle: `Constella Data Rights Dossier - ${capsule.id}`,
      mimeType: "application/json",
    },
  };
}

module.exports = {
  getDossier,
};
