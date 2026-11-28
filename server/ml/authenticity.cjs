const fs = require("node:fs");
const path = require("node:path");
const { RandomForestClassifier } = require("ml-random-forest");

const MODEL_ARTIFACT_PATH = path.resolve(__dirname, "../../artifacts/models/constella-authenticity-rf.json");
const MODEL_CARD_PATH = path.resolve(__dirname, "../../artifacts/models/constella-authenticity-model-card.json");

const FEATURE_NAMES = [
  "row_count_log",
  "column_count_log",
  "numeric_ratio",
  "categorical_ratio",
  "missing_rate",
  "duplicate_rate",
  "outlier_rate",
  "high_cardinality_ratio",
  "pii_like_column_ratio",
  "id_like_column_ratio",
  "timestamp_column_ratio",
  "target_entropy",
  "schema_drift_score",
  "invalid_value_rate",
];

let cachedArtifact = null;
let cachedMtime = 0;

function clamp(value, minimum = 0, maximum = 1) {
  return Math.min(maximum, Math.max(minimum, Number(value) || 0));
}

function ratio(value, total) {
  return total ? clamp(value / total) : 0;
}

function vectorizeProfile(profile) {
  const columnCount = Math.max(1, Number(profile.columnCount) || 1);
  return [
    clamp(Math.log10(Math.max(1, Number(profile.rowCount) || 1) + 1) / 6),
    clamp(Math.log10(columnCount + 1) / 4),
    clamp(profile.numericRatio),
    clamp(profile.categoricalRatio),
    clamp(profile.missingRate),
    clamp(profile.duplicateRate),
    clamp(profile.outlierRate),
    clamp(profile.highCardinalityRatio),
    ratio(profile.piiLikeColumnCount, columnCount),
    ratio(profile.idLikeColumnCount, columnCount),
    ratio(profile.timestampColumnCount, columnCount),
    clamp(profile.targetEntropy),
    clamp(profile.schemaDriftScore),
    clamp(profile.invalidValueRate),
  ];
}

function buildDemoUploadProfile(analysis) {
  const columns = analysis.detectedColumns || [];
  const piiFields = analysis.piiFields || [];
  return {
    datasetId: "constella-demo-owner-upload",
    category: "behavior_analytics",
    rowCount: analysis.rowCount || 1200,
    columnCount: columns.length,
    numericRatio: 0.44,
    categoricalRatio: 0.56,
    missingRate: 0.012,
    duplicateRate: 0.018,
    outlierRate: 0.024,
    highCardinalityRatio: 0.14,
    piiLikeColumnCount: piiFields.length,
    idLikeColumnCount: piiFields.length,
    timestampColumnCount: 0,
    targetEntropy: 0.72,
    schemaDriftScore: 0.018,
    invalidValueRate: 0.01,
  };
}

function riskFlags(profile) {
  const flags = [];
  if (profile.missingRate > 0.18) flags.push("HIGH_MISSINGNESS");
  if (profile.duplicateRate > 0.16) flags.push("DUPLICATE_SPIKE");
  if (profile.outlierRate > 0.18) flags.push("OUTLIER_SPIKE");
  if (profile.schemaDriftScore > 0.16) flags.push("SCHEMA_DRIFT");
  if (profile.invalidValueRate > 0.12) flags.push("INVALID_VALUE_SPIKE");
  if (profile.highCardinalityRatio > 0.72) flags.push("HIGH_CARDINALITY_LEAKAGE_RISK");
  return flags;
}

function readJson(filePath) {
  return JSON.parse(fs.readFileSync(filePath, "utf8"));
}

function loadArtifact() {
  if (!fs.existsSync(MODEL_ARTIFACT_PATH)) return null;
  const mtime = fs.statSync(MODEL_ARTIFACT_PATH).mtimeMs;
  if (!cachedArtifact || cachedMtime !== mtime) {
    cachedArtifact = readJson(MODEL_ARTIFACT_PATH);
    cachedMtime = mtime;
  }
  return cachedArtifact;
}

function getModelCard() {
  if (fs.existsSync(MODEL_CARD_PATH)) return readJson(MODEL_CARD_PATH);
  return {
    modelVersion: "constella-rf-authenticity-untrained",
    trainingStatus: "not-trained",
    currentInsightMode: "aggregate demo report without trained model artifact",
    intendedModel: "random forest capsule authenticity and quality classifier",
    rawTrainingDataShared: false,
    datasetCount: 0,
    categories: [],
    metrics: null,
  };
}

function scoreProfile(profile) {
  const artifact = loadArtifact();
  if (!artifact?.model) {
    return {
      modelVersion: "constella-rf-authenticity-untrained",
      trainingStatus: "not-trained",
      authenticityScore: 0,
      predictedLabel: "untrained",
      qualityBand: "untrained",
      riskFlags: riskFlags(profile),
      profile,
    };
  }

  const classifier = RandomForestClassifier.load(artifact.model);
  const vector = vectorizeProfile(profile);
  const rawModelProbability = Number(classifier.predictProbability([vector], 1)[0] || 0);
  const flags = riskFlags(profile);
  const profileHealth = clamp(
    1 -
      profile.missingRate * 1.1 -
      profile.duplicateRate * 1.4 -
      profile.outlierRate * 0.9 -
      profile.schemaDriftScore * 1.3 -
      profile.invalidValueRate * 1.4 -
      Math.max(0, profile.highCardinalityRatio - 0.72) * 0.4
  );
  const calibratedProbability = clamp(
    rawModelProbability * 0.35 + profileHealth * 0.65 - Math.min(0.36, flags.length * 0.04)
  );
  const authenticityScore = Math.round(calibratedProbability * 100);
  const predictedLabel = authenticityScore >= 65 && flags.length < 3 ? "trusted" : "suspicious";
  return {
    modelVersion: artifact.modelVersion,
    trainingStatus: "trained",
    trainedAt: artifact.trainedAt,
    authenticityScore,
    predictedLabel,
    qualityBand: authenticityScore >= 85 ? "high" : authenticityScore >= 65 ? "review" : "risk",
    rawModelProbability: Number(rawModelProbability.toFixed(4)),
    calibrationPolicy: "bounded random forest probability plus deterministic profile-health calibration",
    riskFlags: flags,
    featureNames: FEATURE_NAMES,
    featureVector: vector,
    profile,
  };
}

module.exports = {
  FEATURE_NAMES,
  MODEL_ARTIFACT_PATH,
  MODEL_CARD_PATH,
  buildDemoUploadProfile,
  getModelCard,
  loadArtifact,
  riskFlags,
  scoreProfile,
  vectorizeProfile,
};
