const fs = require("node:fs");
const path = require("node:path");

const baseUrl = process.env.CONSTELLA_API_BASE || "http://127.0.0.1:8797";
const cleanCsv = fs.readFileSync(path.join(__dirname, "..", "examples", "analyze-in-site", "01-wellness-clean.csv"), "utf8");

async function request(path, options = {}) {
  const response = await fetch(`${baseUrl}${path}`, {
    ...options,
    headers: {
      "Content-Type": "application/json",
      "X-Constella-Client": "smoke-test",
      ...(options.headers || {}),
    },
  });
  const text = await response.text();
  const body = text ? JSON.parse(text) : {};
  return {
    body,
    status: response.status,
  };
}

function assert(condition, message) {
  if (!condition) {
    throw new Error(message);
  }
}

async function main() {
  const health = await request("/api/health");
  assert(health.status === 200, "health should return 200");

  const config = await request("/api/config");
  assert(config.status === 200, "config should return 200");
  assert(config.body.solana.network === "devnet", "config should expose Solana devnet");
  assert(config.body.solana.paymentAsset.code === "SOL", "payment asset must stay native SOL");
  assert(config.body.x402.currentMode === "phase-14-wallet-devnet-native-sol-gate", "x402 mode should require Phantom devnet native SOL");
  assert(config.body.x402.demoProofs === "disabled-for-web-app", "web app must not accept labeled demo payment proofs");
  assert(config.body.agentPolicy.rawDataAccess === false, "agent policy must deny raw data access");
  assert(config.body.agentPolicy.paymentAsset === "SOL", "agent policy must use SOL");

  const agentPolicies = await request("/api/agents/policies");
  assert(agentPolicies.status === 200, "agent policies should return 200");
  assert(agentPolicies.body.allowedActions.includes("access_grant"), "agent access grant action should be allowlisted");
  assert(agentPolicies.body.policy.access.requiresPaidState, "access grant must require paid state");

  const registry = await request("/api/contracts/registry");
  assert(registry.status === 200, "registry config should return 200");
  assert(registry.body.events.includes("PayoutRecorded"), "registry should expose typed payout event");

  const privacyCapabilities = await request("/api/privacy/capabilities");
  assert(privacyCapabilities.status === 200, "privacy capabilities should return 200");
  assert(privacyCapabilities.body.poseidonHostFunctions === "available", "Poseidon host functions should be available");
  assert(privacyCapabilities.body.fullZkVerifier === "stretch", "full ZK verifier must remain stretch");

  const authenticityModel = await request("/api/models/authenticity");
  assert(authenticityModel.status === 200, "authenticity model endpoint should return 200");
  assert(authenticityModel.body.modelCard.trainingStatus === "trained", "random forest model artifact should be trained");
  assert(authenticityModel.body.modelCard.datasetCount === 7, "random forest model should expose seven datasets");
  assert(authenticityModel.body.modelCard.metrics.accuracy >= 0.8, "random forest model should expose baseline accuracy");
  assert(authenticityModel.body.modelCard.rawTrainingDataShared === false, "random forest model card must keep raw rows local");

  const analysis = await request("/api/uploads/analyze", {
    method: "POST",
    body: JSON.stringify({ fileName: "01-wellness-clean.csv", csvText: cleanCsv }),
  });
  assert(analysis.status === 200, "upload analysis should return 200");
  assert(analysis.body.analysis.privacyScore >= 90, "analysis should return high privacy score");
  assert(analysis.body.analysis.privacyReview.commitment.startsWith("poseidon_bn254_0x"), "analysis should return a BN254 Poseidon preview");
  assert(analysis.body.analysis.privacyReview.hashes.salt === "sealed", "analysis must not disclose salt preimage");
  assert(analysis.body.analysis.modelReview.trainingStatus === "trained", "analysis should expose trained random forest review");
  assert(analysis.body.analysis.modelReview.predictedLabel === "trusted", "uploaded clean analysis should enter trusted model state");
  assert(analysis.body.analysis.modelReview.authenticityScore >= 65, "uploaded clean analysis should expose review-or-high authenticity score");
  assert(!JSON.stringify(analysis.body).includes("P001,Female"), "analysis response must not return raw CSV rows");

  const extensionImport = await request("/api/extension-imports", {
    method: "POST",
    body: JSON.stringify({
      events: [
        {
          capturedAt: new Date().toISOString(),
          sourceDomain: "127.0.0.1",
          category: "workspace",
          action: "product_view",
          productLabel: "product-w01",
          priceBand: "band-100-249",
        },
      ],
    }),
  });
  assert(extensionImport.status === 201, "extension import should return 201");
  assert(extensionImport.body.import.profileSource === "chrome-extension", "extension import should expose Chrome connector source");
  assert(!JSON.stringify(extensionImport.body).includes("product-w01"), "extension import response must not return local event rows");

  const extensionAnalysis = await request(`/api/extension-imports/${extensionImport.body.import.importId}`);
  assert(extensionAnalysis.status === 200, "fresh extension import should be consumable");
  assert(extensionAnalysis.body.analysis.profileSource === "chrome-extension", "consumed import should retain Chrome connector source");
  assert(extensionAnalysis.body.analysis.rowCount === 1, "consumed import should profile local event count");
  assert(!JSON.stringify(extensionAnalysis.body).includes("product-w01"), "consumed import must not return raw event rows");

  const reusedExtensionImport = await request(`/api/extension-imports/${extensionImport.body.import.importId}`);
  assert(reusedExtensionImport.status === 404, "extension import code should be single-use");

  const sequence = Math.floor(Date.now() % 1000);
  const created = await request("/api/capsules", {
    method: "POST",
    body: JSON.stringify({
      analysis: analysis.body.analysis,
      wallet: "DEMO-SMOKE",
      sequence,
    }),
  });
  assert(created.status === 201, "capsule creation should return 201");
  const capsuleId = created.body.capsule.id;
  assert(created.body.capsule.commitment.startsWith("poseidon_bn254_0x"), "capsule should expose Poseidon commitment");
  assert(created.body.capsule.privacy.hashes.nullifier === "sealed", "capsule must keep nullifier preimage sealed");
  assert(created.body.capsule.modelReview.trainingStatus === "trained", "capsule should retain model review");

  const privacy = await request(`/api/privacy/capsules/${capsuleId}`);
  assert(privacy.status === 200, "capsule privacy endpoint should return 200");
  assert(privacy.body.verification.verified, "capsule privacy commitment should verify");
  assert(privacy.body.privacy.selectiveDisclosure.sealed.includes("raw rows"), "privacy state should seal raw rows");

  const privacyAgent = await request("/api/agents/privacy-agent/actions", {
    method: "POST",
    body: JSON.stringify({
      actionType: "privacy_review",
      capsuleId,
      agent: "Privacy Agent",
    }),
  });
  assert(privacyAgent.status === 200, "privacy agent should return 200");
  assert(privacyAgent.body.decision.safeguards.length >= 3, "privacy agent should return safeguards");
  assert(privacyAgent.body.capsule.agentRiskLevel, "privacy agent should update capsule risk level");

  const priceAgent = await request("/api/agents/privacy-agent/actions", {
    method: "POST",
    body: JSON.stringify({
      actionType: "price_recommendation",
      capsuleId,
      agent: "Privacy Agent",
      apply: true,
    }),
  });
  assert(priceAgent.status === 200, "price recommendation should return 200");
  assert(priceAgent.body.capsule.agentSuggestedPrice >= 0.01, "price agent should write suggested price");
  assert(priceAgent.body.event.actionType === "price_recommendation", "price action should stay allowlisted");

  const listingAgent = await request("/api/agents/privacy-agent/actions", {
    method: "POST",
    body: JSON.stringify({
      actionType: "listing_prepare",
      capsuleId,
      agent: "Privacy Agent",
    }),
  });
  assert(listingAgent.status === 200, "listing agent should return 200");
  assert(listingAgent.body.capsule.status === "draft", "chain confirmation is required to list");

  const blockedAccess = await request("/api/agents/payment-agent/actions", {
    method: "POST",
    body: JSON.stringify({
      actionType: "access_grant",
      capsuleId,
      agent: "Payment Agent",
    }),
  });
  assert(blockedAccess.status === 409, "access grant should block before payment");
  assert(blockedAccess.body.result.decision.status === "blocked", "blocked access should return decision");

  const locked = await request(`/api/insights/${capsuleId}/report`);
  assert(locked.status === 402, "report should require payment before x402 verification");
  assert(locked.body.error.code === "PAYMENT_REQUIRED", "locked report should expose PAYMENT_REQUIRED");
  assert(locked.body.payment.asset === "SOL", "payment asset should be native SOL");
  assert(locked.body.payment.createIntentEndpoint === "/api/payments/x402/intent", "locked report should point to payment intent endpoint");

  const dossier = await request(`/api/dossiers/${capsuleId}`);
  assert(dossier.status === 200, "dossier should return 200");
  const payouts = await request("/api/payouts");
  assert(payouts.status === 200, "payouts should return 200");
  assert(payouts.body.eventId.startsWith("payout_evt_0x"), "payout event should look like protocol event metadata");
  assert(payouts.body.asset === "SOL", "payout asset should be SOL");
  assert(payouts.body.collectiveCapsules.length >= 1, "payouts should include collective capsules");
  assert(payouts.body.topContributors.length >= 1, "payouts should include scored contributor cohorts");
  assert(payouts.body.collectiveCapsules[0].contributorShares.length >= 1, "collective payout should include contributor shares");
  assert(payouts.body.contractEvent === "PayoutRecorded", "payouts should expose Anchor payout event");

  const unpaid = await request("/api/payments/x402/verify",{method:"POST",body:JSON.stringify({capsuleId,demo:true})});
  assert(unpaid.status===400,"DEMO cannot unlock a paid report");
  const market = await request("/api/marketplace");
  assert(!market.body.capsules.some(c=>c.id===capsuleId),"unsigned draft must stay off marketplace");
  console.log("API smoke passed: model, extension import, privacy witness, agent policy, dossier, payout forecast, unsigned draft and HTTP 402");
}
main().catch(e=>{console.error(e);process.exitCode=1;});
