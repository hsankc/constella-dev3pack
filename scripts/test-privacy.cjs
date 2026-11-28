const { poseidon5 } = require("poseidon-lite");
const {
  computePoseidonCommitment,
  createCapsulePrivacyState,
  getPrivacyCapabilities,
  verifyCapsulePrivacyState,
} = require("../server/services/privacy.cjs");

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

function sampleAnalysis(extra = {}) {
  return {
    fileName: "privacy-test.csv",
    rowCount: 1200,
    detectedColumns: ["age_range", "city_region", "email", "phone"],
    piiFields: ["email", "phone"],
    maskedFields: ["email -> sha256_alias", "phone -> region_bucket"],
    consentFlags: ["ALLOW_AGGREGATE_INSIGHT", "DENY_RAW_DATA_ACCESS"],
    ...extra,
  };
}

function makeCapsule(capsuleId, privacy) {
  return {
    id: capsuleId,
    commitment: privacy.commitment,
    privacy,
  };
}

function main() {
  const vector = `0x${poseidon5([1n, 2n, 3n, 4n, 5n]).toString(16).padStart(64, "0")}`;
  assert(
    vector === "0x0dab9449e4a1398a15224c0b15a49d598b2174d305a316c918125f8feeb123c0",
    "poseidon-lite known vector should stay stable"
  );

  const deterministic = createCapsulePrivacyState({
    analysis: sampleAnalysis(),
    capsuleId: "CAP-PRIVACY-001",
    deterministicSeed: "privacy-test",
  });
  const repeated = createCapsulePrivacyState({
    analysis: sampleAnalysis(),
    capsuleId: "CAP-PRIVACY-001",
    deterministicSeed: "privacy-test",
  });
  const changed = createCapsulePrivacyState({
    analysis: sampleAnalysis({ rowCount: 1201 }),
    capsuleId: "CAP-PRIVACY-002",
    deterministicSeed: "privacy-test",
  });

  assert(deterministic.commitment === repeated.commitment, "same private inputs should produce the same commitment");
  assert(deterministic.commitment !== changed.commitment, "changed dataset fingerprint should change the commitment");
  assert(deterministic.hashes.dataset === "sealed", "dataset fingerprint must stay sealed");
  assert(deterministic.hashes.nullifier === "sealed", "nullifier preimage must stay sealed");
  assert(deterministic.hashes.salt === "sealed", "salt preimage must stay sealed");
  assert(JSON.stringify(deterministic).includes("privacy-test") === false, "deterministic seed must not leak publicly");

  const verification = verifyCapsulePrivacyState(makeCapsule("CAP-PRIVACY-001", deterministic));
  assert(verification.verified, "stored private witness should verify against the published commitment");

  const tampered = verifyCapsulePrivacyState({
    ...makeCapsule("CAP-PRIVACY-001", deterministic),
    commitment: `${deterministic.commitment.slice(0, -1)}0`,
  });
  assert(!tampered.verified, "tampered public commitment should fail verification");

  let rejectedWrongArity = false;
  try {
    computePoseidonCommitment([1n, 2n, 3n, 4n]);
  } catch {
    rejectedWrongArity = true;
  }
  assert(rejectedWrongArity, "commitment adapter must reject input arrays outside the five-field policy");

  const capabilities = getPrivacyCapabilities();
  assert(capabilities.commitmentScheme === "poseidon-bn254-circom-t6", "commitment scheme must match the circuit");
  assert(capabilities.rawDataOnChain === false, "capability matrix should reject raw data on-chain");
  assert(capabilities.fullZkVerifier === "stretch", "full ZK verifier must remain an explicit stretch goal");

  console.log(
    JSON.stringify(
      {
        ok: true,
        scheme: deterministic.commitmentScheme,
        vector,
        commitment: deterministic.commitment,
        protocolVersion: capabilities.protocolVersion,
        rawDataOnChain: capabilities.rawDataOnChain,
        fullZkVerifier: capabilities.fullZkVerifier,
      },
      null,
      2
    )
  );
}

main();
