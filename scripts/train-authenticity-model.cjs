const fs = require("node:fs");
const path = require("node:path");
const { createHash } = require("node:crypto");
const { parse } = require("csv-parse");
const { RandomForestClassifier } = require("ml-random-forest");
const {
  FEATURE_NAMES,
  MODEL_ARTIFACT_PATH,
  MODEL_CARD_PATH,
  vectorizeProfile,
} = require("../server/ml/authenticity.cjs");

const ROOT = path.resolve(__dirname, "..");
const MANIFEST_PATH = path.join(ROOT, "data", "CONSTELLA_KAGGLE_DATASETS_MANIFEST.json");
const MAX_PROFILE_ROWS = 5000;
const MODEL_VERSION = "constella-rf-authenticity-v1";

function clamp(value, minimum = 0, maximum = 1) {
  return Math.min(maximum, Math.max(minimum, Number(value) || 0));
}

function normalizeName(value) {
  return String(value || "")
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "");
}

function isNumeric(value) {
  if (value === null || value === undefined || String(value).trim() === "") return false;
  return Number.isFinite(Number(value));
}

function entropy(counts) {
  const values = [...counts.values()];
  const total = values.reduce((sum, value) => sum + value, 0);
  if (!total || values.length < 2) return 0;
  const raw = values.reduce((sum, value) => {
    const probability = value / total;
    return sum - probability * Math.log2(probability);
  }, 0);
  return clamp(raw / Math.log2(values.length));
}

function createColumnStats() {
  return {
    nonEmpty: 0,
    numeric: 0,
    unique: new Set(),
    numericSamples: [],
  };
}

function findTargetColumn(columns, targetCandidate) {
  const normalizedTarget = normalizeName(targetCandidate);
  if (!normalizedTarget || normalizedTarget.startsWith("derived")) return null;
  return (
    columns.find((column) => normalizeName(column) === normalizedTarget) ||
    columns.find((column) => normalizedTarget.includes(normalizeName(column))) ||
    null
  );
}

function countOutliers(statsByColumn) {
  let sampleCount = 0;
  let outlierCount = 0;
  for (const stats of statsByColumn.values()) {
    const values = stats.numericSamples;
    if (values.length < 8) continue;
    const mean = values.reduce((sum, value) => sum + value, 0) / values.length;
    const variance = values.reduce((sum, value) => sum + (value - mean) ** 2, 0) / values.length;
    const standardDeviation = Math.sqrt(variance);
    if (!standardDeviation) continue;
    for (const value of values) {
      sampleCount += 1;
      if (Math.abs(value - mean) / standardDeviation > 3) outlierCount += 1;
    }
  }
  return sampleCount ? outlierCount / sampleCount : 0;
}

async function profileFile(dataset, file) {
  const absolutePath = path.join(ROOT, file.path);
  const statsByColumn = new Map();
  const seenRows = new Set();
  const targetCounts = new Map();
  let sampledRows = 0;
  let duplicateRows = 0;
  let missingCells = 0;
  let nonEmptyCells = 0;
  let numericCells = 0;
  let columns = [];
  let targetColumn = null;

  const parser = fs.createReadStream(absolutePath).pipe(
    parse({
      columns: true,
      bom: true,
      delimiter: file.format === "tsv" ? "\t" : ",",
      relax_column_count: true,
      relax_quotes: true,
      skip_empty_lines: true,
      to: MAX_PROFILE_ROWS,
    })
  );

  for await (const row of parser) {
    if (!columns.length) {
      columns = Object.keys(row);
      for (const column of columns) statsByColumn.set(column, createColumnStats());
      targetColumn = findTargetColumn(columns, dataset.targetCandidate);
    }

    sampledRows += 1;
    const rowKey = JSON.stringify(row);
    if (seenRows.has(rowKey)) duplicateRows += 1;
    else seenRows.add(rowKey);

    for (const column of columns) {
      const value = row[column];
      const stats = statsByColumn.get(column);
      if (value === null || value === undefined || String(value).trim() === "") {
        missingCells += 1;
        continue;
      }

      nonEmptyCells += 1;
      stats.nonEmpty += 1;
      if (stats.unique.size < MAX_PROFILE_ROWS) stats.unique.add(String(value));
      if (isNumeric(value)) {
        const number = Number(value);
        numericCells += 1;
        stats.numeric += 1;
        if (stats.numericSamples.length < 400) stats.numericSamples.push(number);
      }
    }

    if (targetColumn) {
      const targetValue = String(row[targetColumn] ?? "missing");
      targetCounts.set(targetValue, (targetCounts.get(targetValue) || 0) + 1);
    }
  }

  const columnCount = columns.length;
  const totalCells = Math.max(1, sampledRows * Math.max(1, columnCount));
  const highCardinalityColumns = [...statsByColumn.values()].filter(
    (stats) => stats.nonEmpty && stats.unique.size / stats.nonEmpty > 0.85
  ).length;
  const piiPattern = /(email|phone|name|address|gender|age|income|patient|person|neighbour|customer|cardholder|race|marital)/i;
  const idPattern = /(id|uuid|email|phone|customer|patient|person|invoice|transaction|cardholder)/i;
  const timestampPattern = /(date|time|day|hour|scheduled)/i;

  return {
    datasetId: dataset.id,
    category: dataset.category,
    rowCount: file.rows,
    sampledRows,
    columnCount,
    numericRatio: nonEmptyCells ? numericCells / nonEmptyCells : 0,
    categoricalRatio: nonEmptyCells ? 1 - numericCells / nonEmptyCells : 0,
    missingRate: missingCells / totalCells,
    duplicateRate: sampledRows ? duplicateRows / sampledRows : 0,
    outlierRate: countOutliers(statsByColumn),
    highCardinalityRatio: columnCount ? highCardinalityColumns / columnCount : 0,
    piiLikeColumnCount: columns.filter((column) => piiPattern.test(column)).length,
    idLikeColumnCount: columns.filter((column) => idPattern.test(column)).length,
    timestampColumnCount: columns.filter((column) => timestampPattern.test(column)).length,
    targetEntropy: targetColumn ? entropy(targetCounts) : 0.5,
    schemaDriftScore: 0.01,
    invalidValueRate: 0.01,
    targetColumn,
  };
}

function mulberry32(seed) {
  return function random() {
    let value = (seed += 0x6d2b79f5);
    value = Math.imul(value ^ (value >>> 15), value | 1);
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  };
}

function jitter(random, range = 0.03) {
  return (random() * 2 - 1) * range;
}

function trustedVariant(profile, random) {
  return {
    ...profile,
    rowCount: Math.max(10, Math.round(profile.rowCount * (1 + jitter(random, 0.08)))),
    missingRate: clamp(profile.missingRate + jitter(random, 0.025)),
    duplicateRate: clamp(profile.duplicateRate + jitter(random, 0.02)),
    outlierRate: clamp(profile.outlierRate + jitter(random, 0.02)),
    schemaDriftScore: clamp(profile.schemaDriftScore + Math.abs(jitter(random, 0.025))),
    invalidValueRate: clamp(profile.invalidValueRate + Math.abs(jitter(random, 0.015))),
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
    variant.missingRate = clamp(profile.missingRate + intensity * 0.55);
    variant.duplicateRate = clamp(profile.duplicateRate + intensity * 0.5);
    variant.outlierRate = clamp(profile.outlierRate + intensity * 0.45);
    variant.schemaDriftScore = clamp(profile.schemaDriftScore + intensity * 0.6);
    variant.invalidValueRate = clamp(profile.invalidValueRate + intensity * 0.55);
  }
  return variant;
}

function shuffle(values, random) {
  const copy = [...values];
  for (let index = copy.length - 1; index > 0; index -= 1) {
    const swapIndex = Math.floor(random() * (index + 1));
    [copy[index], copy[swapIndex]] = [copy[swapIndex], copy[index]];
  }
  return copy;
}

function splitSamples(samples, random) {
  const trusted = shuffle(samples.filter((sample) => sample.label === 1), random);
  const suspicious = shuffle(samples.filter((sample) => sample.label === 0), random);
  const split = (values) => Math.max(1, Math.floor(values.length * 0.8));
  return {
    train: shuffle([...trusted.slice(0, split(trusted)), ...suspicious.slice(0, split(suspicious))], random),
    test: shuffle([...trusted.slice(split(trusted)), ...suspicious.slice(split(suspicious))], random),
  };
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

function summarizeImportance(rawImportance) {
  if (!Array.isArray(rawImportance)) return [];
  let values = rawImportance;
  if (rawImportance.length && Array.isArray(rawImportance[0])) {
    values = FEATURE_NAMES.map((_, featureIndex) => {
      const column = rawImportance.map((row) => Number(row[featureIndex]) || 0);
      return column.reduce((sum, value) => sum + value, 0) / Math.max(1, column.length);
    });
  }
  const total = values.reduce((sum, value) => sum + (Number(value) || 0), 0) || 1;
  return FEATURE_NAMES.map((feature, index) => ({
    feature,
    importance: Number(((Number(values[index]) || 0) / total).toFixed(4)),
  })).sort((left, right) => right.importance - left.importance);
}

async function main() {
  const manifest = JSON.parse(fs.readFileSync(MANIFEST_PATH, "utf8"));
  const profiles = [];
  for (const dataset of manifest.datasets) {
    for (const file of dataset.files) {
      profiles.push(await profileFile(dataset, file));
    }
  }

  const random = mulberry32(20260601);
  const samples = [];
  for (const profile of profiles) {
    for (let index = 0; index < 14; index += 1) {
      samples.push({ profile: trustedVariant(profile, random), label: 1, source: "trusted" });
    }
    for (const type of ["missingness", "duplicates", "outliers", "schema_drift", "pii_leakage", "invalid_values", "mixed"]) {
      for (const intensity of [0.2, 0.42]) {
        samples.push({ profile: corruptedVariant(profile, type, intensity), label: 0, source: type });
      }
    }
  }

  const split = splitSamples(samples, random);
  const trainingSet = split.train.map((sample) => vectorizeProfile(sample.profile));
  const trainingLabels = split.train.map((sample) => sample.label);
  const testSet = split.test.map((sample) => vectorizeProfile(sample.profile));
  const testLabels = split.test.map((sample) => sample.label);
  const options = { seed: 20260601, maxFeatures: 0.8, replacement: true, nEstimators: 61 };
  const classifier = new RandomForestClassifier(options);
  classifier.train(trainingSet, trainingLabels);
  const predicted = classifier.predict(testSet);
  const metrics = calculateMetrics(testLabels, predicted);
  const trainedAt = new Date().toISOString();
  const artifactHash = createHash("sha256")
    .update(JSON.stringify({ profiles, metrics, options, modelVersion: MODEL_VERSION }))
    .digest("hex");
  const featureImportance = summarizeImportance(classifier.featureImportance());
  const categories = [...new Set(manifest.datasets.map((dataset) => dataset.category))];
  const datasetSummary = profiles.map((profile) => ({
    datasetId: profile.datasetId,
    category: profile.category,
    rowCount: profile.rowCount,
    sampledRows: profile.sampledRows,
    columnCount: profile.columnCount,
    targetColumn: profile.targetColumn,
  }));
  const modelCard = {
    modelVersion: MODEL_VERSION,
    trainingStatus: "trained",
    trainedAt,
    artifactHash,
    library: "ml-random-forest",
    csvParser: "csv-parse",
    intendedModel: "random forest capsule authenticity and quality classifier",
    currentInsightMode: "trained capsule profile classifier; raw training rows stay local",
    rawTrainingDataShared: false,
    datasetCount: manifest.datasets.length,
    profileCount: profiles.length,
    categories,
    trainingSamples: split.train.length,
    testSamples: split.test.length,
    metrics,
    featureImportance,
    limitations: [
      "Hackathon model uses public Kaggle baselines and generated corruption variants.",
      "Score is a quality/authenticity signal, not a legal verification certificate.",
      "Production retraining, drift monitoring, and external validation remain future work.",
    ],
  };
  const artifact = {
    ...modelCard,
    featureNames: FEATURE_NAMES,
    options,
    datasetSummary,
    baselineProfiles: profiles,
    model: classifier.toJSON(),
  };

  fs.mkdirSync(path.dirname(MODEL_ARTIFACT_PATH), { recursive: true });
  fs.writeFileSync(MODEL_ARTIFACT_PATH, `${JSON.stringify(artifact, null, 2)}\n`);
  fs.writeFileSync(MODEL_CARD_PATH, `${JSON.stringify(modelCard, null, 2)}\n`);
  console.log(
    JSON.stringify(
      {
        ok: true,
        modelVersion: MODEL_VERSION,
        artifactHash,
        datasetCount: manifest.datasets.length,
        profileCount: profiles.length,
        trainingSamples: split.train.length,
        testSamples: split.test.length,
        metrics,
        topFeatures: featureImportance.slice(0, 5),
        artifactPath: path.relative(ROOT, MODEL_ARTIFACT_PATH),
      },
      null,
      2
    )
  );
}

main().catch((error) => {
  console.error(error.stack || error.message);
  process.exit(1);
});
