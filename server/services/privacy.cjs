const crypto = require("node:crypto");
const { poseidon5 } = require("poseidon-lite");

const BN254_SCALAR_FIELD = BigInt("21888242871839275222246405745257275088548364400416034343698204186575808495617");
const COMMITMENT_SCHEME = "poseidon-bn254-circom-t6";
const PRIVACY_DOMAIN = "constella:privacy-capsule:v1";
const privacyWitnesses = new Map();

const capabilities = Object.freeze({
  protocol: "Poseidon BN254",
  protocolVersion: 1,
  network: "solana:devnet",
  poseidonHostFunctions: "available",
  poseidonRustSdk: "solana-poseidon",
  contractAdapter: "poseidon_commitment(inputs[5])",
  commitmentScheme: COMMITMENT_SCHEME,
  verifierState: "commitment-anchor-ready",
  fullZkVerifier: "stretch",
  rawDataOnChain: false,
});

function stableSerialize(value) {
  if (Array.isArray(value)) {
    return `[${value.map(stableSerialize).join(",")}]`;
  }
  if (value && typeof value === "object") {
    return `{${Object.keys(value)
      .sort()
      .map((key) => `${JSON.stringify(key)}:${stableSerialize(value[key])}`)
      .join(",")}}`;
  }
  return JSON.stringify(value);
}

function digestHex(domain, payload) {
  return crypto
    .createHash("sha256")
    .update(`${PRIVACY_DOMAIN}:${domain}:${stableSerialize(payload)}`)
    .digest("hex");
}

function fieldElement(domain, payload) {
  return BigInt(`0x${digestHex(domain, payload)}`) % BN254_SCALAR_FIELD;
}

function fieldHex(value) {
  return `0x${value.toString(16).padStart(64, "0")}`;
}

function randomFieldElement() {
  return BigInt(`0x${crypto.randomBytes(32).toString("hex")}`) % BN254_SCALAR_FIELD;
}

function computePoseidonCommitment(inputs) {
  if (!Array.isArray(inputs) || inputs.length !== 5) {
    throw new Error("Constella privacy commitment requires exactly five BN254 field elements.");
  }
  return `poseidon_bn254_${fieldHex(poseidon5(inputs))}`;
}

function makeWitness({ analysis, capsuleId, deterministicSeed }) {
  const datasetFingerprint = {
    capsuleId,
    fileName: analysis.fileName,
    rowCount: analysis.rowCount,
    detectedColumns: analysis.detectedColumns,
    piiFields: analysis.piiFields,
    maskedFields: analysis.maskedFields,
  };
  const consentFingerprint = analysis.consentFlags;
  const schemaFingerprint = analysis.detectedColumns;
  const datasetField = fieldElement("dataset", datasetFingerprint);
  const consentField = fieldElement("consent", consentFingerprint);
  const schemaField = fieldElement("schema", schemaFingerprint);
  const nullifierField = deterministicSeed
    ? fieldElement("nullifier", `${deterministicSeed}:${capsuleId}`)
    : randomFieldElement();
  const saltField = deterministicSeed
    ? fieldElement("salt", `${deterministicSeed}:${capsuleId}`)
    : randomFieldElement();
  const inputs = [datasetField, consentField, schemaField, nullifierField, saltField];

  return {
    capsuleId,
    commitment: computePoseidonCommitment(inputs),
    inputs,
    hashes: {
      consent: `sha256_0x${digestHex("consent", consentFingerprint)}`,
      schema: `sha256_0x${digestHex("schema", schemaFingerprint)}`,
    },
  };
}

function publicPrivacyState(witness) {
  return {
    protocol: capabilities.protocol,
    protocolVersion: capabilities.protocolVersion,
    network: capabilities.network,
    commitmentScheme: capabilities.commitmentScheme,
    commitment: witness.commitment,
    commitmentInputCount: witness.inputs.length,
    hostFunctions: capabilities.poseidonHostFunctions,
    contractAdapter: capabilities.contractAdapter,
    verifierState: capabilities.verifierState,
    hashes: {
      dataset: "sealed",
      consent: witness.hashes.consent,
      schema: witness.hashes.schema,
      nullifier: "sealed",
      salt: "sealed",
    },
    selectiveDisclosure: {
      disclosed: ["commitment", "consent hash", "schema hash", "license hash", "capsule tx hash"],
      sealed: ["raw rows", "direct PII", "dataset fingerprint", "nullifier preimage", "salt preimage"],
    },
    threatModel: [
      "Raw rows stay off-chain and are never returned to the buyer.",
      "Direct PII is masked before capsule preparation.",
      "Salt and nullifier preimages stay outside public API responses.",
      "A commitment anchor proves integrity boundaries; it is not a full ZK proof pipeline.",
    ],
  };
}

function createPrivacyReview(analysis) {
  const witness = makeWitness({
    analysis,
    capsuleId: "ANALYSIS-PREVIEW",
  });
  return publicPrivacyState(witness);
}

function createCapsulePrivacyState({ analysis, capsuleId, deterministicSeed }) {
  const witness = makeWitness({
    analysis,
    capsuleId,
    deterministicSeed,
  });
  privacyWitnesses.set(capsuleId, witness);
  return publicPrivacyState(witness);
}

function verifyCapsulePrivacyState(capsule) {
  const witness = privacyWitnesses.get(capsule.id);
  if (!witness) {
    return {
      capsuleId: capsule.id,
      verified: false,
      reason: "privacy witness is not available in the active runtime",
      commitment: capsule.commitment,
      capabilities,
    };
  }

  const recomputed = computePoseidonCommitment(witness.inputs);
  const verified =
    capsule.commitment === witness.commitment &&
    capsule.privacy?.commitment === witness.commitment &&
    recomputed === witness.commitment;

  return {
    capsuleId: capsule.id,
    verified,
    reason: verified ? "private witness recomputes to the published Poseidon commitment" : "published commitment does not match the private witness",
    commitment: witness.commitment,
    capabilities,
  };
}

function getPrivacyCapabilities() {
  return { ...capabilities };
}

module.exports = {
  BN254_SCALAR_FIELD,
  COMMITMENT_SCHEME,
  computePoseidonCommitment,
  createCapsulePrivacyState,
  createPrivacyReview,
  getPrivacyCapabilities,
  stableSerialize,
  verifyCapsulePrivacyState,
};
