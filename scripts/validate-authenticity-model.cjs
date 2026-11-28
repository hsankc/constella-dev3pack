const fs = require("node:fs");
const path = require("node:path");
const { createHash } = require("node:crypto");
const { RandomForestClassifier } = require("ml-random-forest");
const {
  FEATURE_NAMES,
  MODEL_ARTIFACT_PATH,
  vectorizeProfile,
} = require("../server/ml/authenticity.cjs");

const ROOT = path.resolve(__dirname, "..");
const REPORT_PATH = path.join(ROOT, "artifacts", "models", "constella-authenticity-validation.json");
const OPTIONS = { seed: 20260601, maxFeatures: 0.8, replacement: true, nEstimators: 61 };
const CORRUPTION_TYPES = [
  "missingness",
  "duplicates",
  "outliers",
  "schema_drift",
  "pii_leakage",
  "invalid_values",
  "mixed",
];

function clamp(value, minimum = 0, maximum = 1) {
  return Math.min(maximum, Math.max(minimum, Number(value) || 0));
}

function mulberry32(seed) {
  return function random() {
    let value = (seed += 0x6d2b79f5);
    value = Math.imul(value ^ (value >>> 15), value | 1);
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  };
}

function jitter(random, range) {
  return (random() * 2 - 1) * range;
}

function shuffle(values, random) {
  const copy = [...values];
  for (let index = copy.length - 1; index > 0; index -= 1) {
    const swapIndex = Math.floor(random() * (index + 1));
    [copy[index], copy[swapIndex]] = [copy[swapIndex], copy[index]];
  }
  return copy;
}

function trustedVariant(profile, random) {
  return {
    ...profile,
    rowCount: Math.max(10, Math.round(profile.rowCount * (1 + jitter(random, 0.1)))),
    missingRate: clamp(profile.missingRate + jitter(random, 0.03)),
    duplicateRate: clamp(profile.duplicateRate + jitter(random, 0.025)),
    outlierRate: clamp(profile.outlierRate + jitter(random, 0.025)),
    schemaDriftScore: clamp(profile.schemaDriftScore + Math.abs(jitter(random, 0.03))),
    invalidValueRate: clamp(profile.invalidValueRate + Math.abs(jitter(random, 0.02))),
  };
}

function corruptedVariant(profile, type, intensity) {
  const variant = { ...profile, corruptionType: type };
  if (type === "missingness") variant.missingRate = clamp(profile.missingRate + intensity);
  if (type === "duplicates") variant.duplicateRate = clamp(profile.duplicateRate + intensity);
  if (type === "outliers") variant.outlierRate = clamp(profile.outlierRate + intensity);
  if (type === "schema_drift") variant.schemaDriftScore = clamp(profile.schemaDriftScore + intensity);
  if (type === "pii_leakage") {
    variant.piiLikeColumnCount = profile.columnCount;
    variant.highCardinalityRatio = clamp(profile.highCardinalityRatio + intensity);
  }
  if (type === "invalid_values") variant.invalidValueRate = clamp(profile.invalidValueRate + intensity);
  if (type === "mixed") {
    variant.missingRate = clamp(profile.missingRate + intensity * 0.6);
    variant.duplicateRate = clamp(profile.duplicateRate + intensity * 0.55);
    variant.outlierRate = clamp(profile.outlierRate + intensity * 0.5);
    variant.schemaDriftScore = clamp(profile.schemaDriftScore + intensity * 0.65);
    variant.invalidValueRate = clamp(profile.invalidValueRate + intensity * 0.6);
  }
  return variant;
}

function createValidationSamples(profiles, seed = 20260601) {
  const random = mulberry32(seed);
  const samples = [];
  for (const profile of profiles) {
    for (let index = 0; index < 8; index += 1) {
      samples.push({ category: profile.category, profile: trustedVariant(profile, random), label: 1, severity: "trusted" });
    }
    for (const type of CORRUPTION_TYPES) {
      for (const intensity of [0.06, 0.12, 0.22]) {
        samples.push({
          category: profile.category,
          profile: corruptedVariant(profile, type, intensity),
          label: 0,
          severity: intensity <= 0.06 ? "mild" : intensity <= 0.12 ? "moderate" : "adversarial",
          corruptionType: type,
        });
      }
    }
  }
  return shuffle(samples, random);
}

function calculateMetrics(expected, predicted) {
  let truePositive = 0;
  let trueNegative = 0;
  let falsePositive = 0;
  let falseNegative = 0;
  for (let index = 0; index < expected.length; index += 1) {
    if (expected[index] === 1 && predicted[index] === 1) truePositive += 1;
    if (expected[index] === 0 && predicted[index] === 0) trueNegative += 1;
    if (expected[index] === 0 && predicted[index] === 1) falsePositive += 1;
    if (expected[index] === 1 && predicted[index] === 0) falseNegative += 1;
  }
  const total = expected.length || 1;
  const precision = truePositive / Math.max(1, truePositive + falsePositive);
  const recall = truePositive / Math.max(1, truePositive + falseNegative);
  return {
    accuracy: Number(((truePositive + trueNegative) / total).toFixed(4)),
    precision: Number(precision.toFixed(4)),
    recall: Number(recall.toFixed(4)),
    f1: Number(((2 * precision * recall) / Math.max(0.0001, precision + recall)).toFixed(4)),
    confusionMatrix: { truePositive, trueNegative, falsePositive, falseNegative },
  };
}

function averageMetrics(entries) {
  const keys = ["accuracy", "precision", "recall", "f1"];
  return Object.fromEntries(
    keys.map((key) => [
      key,
      Number((entries.reduce((sum, entry) => sum + entry.metrics[key], 0) / Math.max(1, entries.length)).toFixed(4)),
    ])
  );
}

function vectorize(profile, featureIndexes) {
  const vector = vectorizeProfile(profile);
  return featureIndexes.map((index) => vector[index]);
}

function trainClassifier(samples, featureIndexes) {
  const classifier = new RandomForestClassifier(OPTIONS);
  classifier.train(
    samples.map((sample) => vectorize(sample.profile, featureIndexes)),
    samples.map((sample) => sample.label)
  );
  return classifier;
}

function evaluateClassifier(classifier, samples, featureIndexes) {
  return calculateMetrics(
    samples.map((sample) => sample.label),
    classifier.predict(samples.map((sample) => vectorize(sample.profile, featureIndexes)))
  );
}

function crossValidate(samples, featureIndexes) {
  const folds = [];
  for (let fold = 0; fold < 5; fold += 1) {
    const train = samples.filter((_, index) => index % 5 !== fold);
    const test = samples.filter((_, index) => index % 5 === fold);
    folds.push({ fold: fold + 1, metrics: evaluateClassifier(trainClassifier(train, featureIndexes), test, featureIndexes) });
  }
  return { folds, average: averageMetrics(folds) };
}

function leaveOneCategoryOut(samples, categories, featureIndexes) {
  return categories.map((category) => {
    const train = samples.filter((sample) => sample.category !== category);
    const test = samples.filter((sample) => sample.category === category);
    return {
      category,
      trainSamples: train.length,
      testSamples: test.length,
      metrics: evaluateClassifier(trainClassifier(train, featureIndexes), test, featureIndexes),
    };
  });
}

function groupBySeverity(samples, featureIndexes) {
  const classifier = trainClassifier(samples.filter((_, index) => index % 5 !== 0), featureIndexes);
  return ["trusted", "mild", "moderate", "adversarial"].map((severity) => {
    const subset = samples.filter((sample, index) => index % 5 === 0 && sample.severity === severity);
    return { severity, samples: subset.length, metrics: evaluateClassifier(classifier, subset, featureIndexes) };
  });
}

function validateReproducibility(samples, featureIndexes) {
  const train = samples.filter((_, index) => index % 5 !== 0);
  const digest = () =>
    createHash("sha256")
      .update(JSON.stringify(trainClassifier(train, featureIndexes).toJSON()))
      .digest("hex");
  const firstHash = digest();
  const secondHash = digest();
  return { deterministic: firstHash === secondHash, firstHash, secondHash };
}

function main() {
  const artifact = JSON.parse(fs.readFileSync(MODEL_ARTIFACT_PATH, "utf8"));
  if (!Array.isArray(artifact.baselineProfiles) || !artifact.baselineProfiles.length) {
    throw new Error("Model artifact does not include baselineProfiles. Run npm run train:model first.");
  }

  const samples = createValidationSamples(artifact.baselineProfiles);
  const allFeatures = FEATURE_NAMES.map((_, index) => index);
  const ablatedFeatureNames = ["schemaDriftScore", "invalidValueRate"];
  const ablatedFeatures = allFeatures.filter((index) => !ablatedFeatureNames.includes(FEATURE_NAMES[index]));
  const crossValidation = crossValidate(samples, allFeatures);
  const categoryHoldout = leaveOneCategoryOut(samples, artifact.categories, allFeatures);
  const corruptionRobustness = groupBySeverity(samples, allFeatures);
  const ablatedCrossValidation = crossValidate(samples, ablatedFeatures);
  const accuracyDrop = Number((crossValidation.average.accuracy - ablatedCrossValidation.average.accuracy).toFixed(4));
  const leakageReview = {
    removedFeatures: ablatedFeatureNames,
    fullFeatureAccuracy: crossValidation.average.accuracy,
    ablatedAccuracy: ablatedCrossValidation.average.accuracy,
    accuracyDrop,
    warning:
      accuracyDrop > 0.12
        ? "Model performance depends heavily on synthetic corruption marker features. Treat the result as a hackathon baseline."
        : "No dominant dependency was detected in this ablation, but external validation is still required.",
  };
  const reproducibility = validateReproducibility(samples, allFeatures);
  const report = {
    reportVersion: "constella-authenticity-validation-v1",
    modelVersion: artifact.modelVersion,
    generatedAt: new Date().toISOString(),
    profileCount: artifact.baselineProfiles.length,
    validationSamples: samples.length,
    categories: artifact.categories,
    crossValidation,
    categoryHoldout,
    corruptionRobustness,
    leakageReview,
    reproducibility,
    limitations: [
      "Validation is local and uses public baseline profiles plus generated perturbations.",
      "A separate externally labeled real-world benchmark is still required before production use.",
      "Authenticity score is a quality signal, not proof that every uploaded row is truthful.",
    ],
  };

  fs.mkdirSync(path.dirname(REPORT_PATH), { recursive: true });
  fs.writeFileSync(REPORT_PATH, `${JSON.stringify(report, null, 2)}\n`);
  console.log(
    JSON.stringify(
      {
        ok: true,
        reportPath: path.relative(ROOT, REPORT_PATH),
        validationSamples: samples.length,
        crossValidation: crossValidation.average,
        categoryHoldout: categoryHoldout.map(({ category, metrics }) => ({ category, accuracy: metrics.accuracy, f1: metrics.f1 })),
        leakageReview,
        reproducibility,
      },
      null,
      2
    )
  );
}

main();
