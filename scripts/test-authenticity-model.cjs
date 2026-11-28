const assert = require("node:assert/strict");
const {
  buildDemoUploadProfile,
  getModelCard,
  loadArtifact,
  scoreProfile,
} = require("../server/ml/authenticity.cjs");

function main() {
  const artifact = loadArtifact();
  assert.ok(artifact, "trained model artifact should exist");
  assert.equal(artifact.modelVersion, "constella-rf-authenticity-v1");
  assert.ok(artifact.metrics.accuracy >= 0.8, "test accuracy should be at least 0.8");

  const trustedProfile = buildDemoUploadProfile({
    rowCount: 1200,
    detectedColumns: ["age_range", "city_region", "purchase_category", "weekly_activity", "email", "phone", "monthly_spend"],
    piiFields: ["email", "phone"],
  });
  const suspiciousProfile = {
    ...trustedProfile,
    missingRate: 0.52,
    duplicateRate: 0.44,
    outlierRate: 0.38,
    schemaDriftScore: 0.45,
    invalidValueRate: 0.4,
    highCardinalityRatio: 0.92,
  };
  const trusted = scoreProfile(trustedProfile);
  const suspicious = scoreProfile(suspiciousProfile);
  const modelCard = getModelCard();

  assert.equal(trusted.trainingStatus, "trained");
  assert.equal(suspicious.trainingStatus, "trained");
  assert.equal(trusted.predictedLabel, "trusted");
  assert.ok(trusted.authenticityScore >= 65, "trusted profile should enter review or high band");
  assert.ok(trusted.authenticityScore >= suspicious.authenticityScore, "trusted profile should score above suspicious profile");
  assert.ok(suspicious.riskFlags.length >= 4, "suspicious profile should expose risk flags");
  assert.equal(modelCard.datasetCount, 7);
  assert.equal(modelCard.rawTrainingDataShared, false);

  console.log(
    JSON.stringify(
      {
        ok: true,
        modelVersion: modelCard.modelVersion,
        datasetCount: modelCard.datasetCount,
        metrics: modelCard.metrics,
        trusted,
        suspicious,
      },
      null,
      2
    )
  );
}

main();
