const { solana } = require("../config.cjs");
const { findCapsule } = require("../data/store.cjs");

function getLockedPaymentIntent(capsule) {
  return {
    capsuleId: capsule.id,
    amount: capsule.price,
    asset: solana.paymentAsset.code,
    assetType: solana.paymentAsset.type,
    network: solana.network,
    receiver: solana.vaultReceiver,
    x402Resource: `/api/insights/${capsule.id}/report`,
    createIntentEndpoint: "/api/payments/x402/intent",
    verifyEndpoint: "/api/payments/x402/verify",
    settlement: "native-sol-system-transfer",
    rawDataAfterPayment: "not_disclosed",
  };
}

function getInsightReport(capsuleId) {
  const capsule = findCapsule(capsuleId);
  if (!capsule) return { kind: "missing" };

  if (!capsule.buyerAccess) {
    return {
      kind: "locked",
      payment: getLockedPaymentIntent(capsule),
    };
  }

  return {
    kind: "ready",
    report: {
      capsuleId: capsule.id,
      summary:
        "The licensed cohort shows strong weekly retention, high category consistency, and lower privacy risk after PII masking.",
      rawData: "not_disclosed",
      modelCard: "Aggregate insight only. No row-level export.",
      licenseHash: capsule.licenseHash,
      accessTxHash: capsule.accessTxHash || "pending",
      accessBuyer: capsule.accessBuyer || "pending",
    },
  };
}

module.exports = {
  getInsightReport,
};
