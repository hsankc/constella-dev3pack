const host = process.env.CONSTELLA_API_HOST || process.env.HOST || "127.0.0.1";
const port = Number(process.env.CONSTELLA_API_PORT || process.env.PORT || 8797);

const service = {
  name: "constella-api",
  phase: "solana-devnet",
  version: "0.15.0",
};

const solana = { network: "devnet", rpcUrl: process.env.SOLANA_RPC_URL || "https://api.devnet.solana.com", vaultReceiver: process.env.TREASURY_ADDRESS || "", paymentAsset: { code: "SOL", type: "native", scale: 9 } };
const fs = require("node:fs");
const deployment = new URL("../deployments/devnet.json", require("node:url").pathToFileURL(__filename));
const deployed = fs.existsSync(deployment) ? JSON.parse(fs.readFileSync(deployment)) : null;
const contractId = "2KdfdPVXn4pjwe6odJuq7U17PjFHPsy5C2xbEhbrpA5M";
const anchor = { registry: { contractId, network: "devnet", status: deployed ? "deployed" : "pending", deployTxHash: deployed?.deploySignature, explorerUrl: "https://explorer.solana.com/address/"+contractId+"?cluster=devnet", events: ["CapsuleListed","CapsuleRevoked","AccessGranted","PayoutRecorded"] } };
const privacy = require("./services/privacy.cjs").getPrivacyCapabilities();

const allowedAgentActions = [
  "privacy_review",
  "price_recommendation",
  "listing_prepare",
  "access_grant",
  "payout_batch",
];

const agentPolicy = {
  version: "phase-9-bounded-agent-policy-v1",
  autonomyModel: "deterministic-guarded-actions",
  paymentAsset: "SOL",
  rawDataAccess: false,
  allowedActions: allowedAgentActions,
  pricing: {
    minSol: 0.010,
    maxSol: 0.120,
    maxAutomaticDeltaPercent: 35,
  },
  privacy: {
    minimumListingPrivacyScore: 90,
    minimumQualityScore: 75,
    sealedFields: ["raw rows", "direct PII", "salt preimage", "nullifier preimage"],
  },
  access: {
    requiresPaidState: true,
    requiresTxHash: true,
    rawDataAfterPayment: "not_disclosed",
  },
  payout: {
    dailyCapSol: 0.5,
    contributorPoolPercent: 85,
    protocolFeePercent: 10,
    agentVerificationFeePercent: 5,
  },
  safeguards: [
    "Agent actions must be allowlisted.",
    "Agent never returns raw rows or direct PII.",
    "Access grant cannot execute before native SOL x402 verification.",
    "Price changes are capped by an owner-safe delta.",
    "Payout batch is prepared as auditable state, not an unlimited transfer.",
  ],
};

module.exports = {
  agentPolicy,
  allowedAgentActions,
  host,
  port,
  privacy,
  service,
  anchor,
  solana,
};
