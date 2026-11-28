const { parse } = require("csv-parse/sync");

const MAX_UPLOAD_BYTES = 1_500_000;
const MAX_PROFILE_ROWS = 5_000;

function clamp(value, minimum = 0, maximum = 1) {
  return Math.min(maximum, Math.max(minimum, Number(value) || 0));
}

function detectDelimiter(csvText) {
  const firstLine = String(csvText).split(/\r?\n/, 1)[0] || "";
  const candidates = [",", "\t", ";"];
  return candidates
    .map((delimiter) => ({ delimiter, count: firstLine.split(delimiter).length - 1 }))
    .sort((left, right) => right.count - left.count)[0].delimiter;
}

function isNumeric(value) {
  if (value === null || value === undefined || String(value).trim() === "") return false;
  return Number.isFinite(Number(value));
}

function entropy(values) {
  if (!values.length) return 0;
  const counts = new Map();
  for (const value of values) counts.set(value, (counts.get(value) || 0) + 1);
  if (counts.size < 2) return 0;
  const raw = [...counts.values()].reduce((sum, count) => {
    const probability = count / values.length;
    return sum - probability * Math.log2(probability);
  }, 0);
  return clamp(raw / Math.log2(counts.size));
}

function outlierRate(statsByColumn) {
  let sampleCount = 0;
  let outlierCount = 0;
  for (const stats of statsByColumn.values()) {
    if (stats.numericSamples.length < 8) continue;
    const mean = stats.numericSamples.reduce((sum, value) => sum + value, 0) / stats.numericSamples.length;
    const variance =
      stats.numericSamples.reduce((sum, value) => sum + (value - mean) ** 2, 0) / stats.numericSamples.length;
    const standardDeviation = Math.sqrt(variance);
    if (!standardDeviation) continue;
    for (const value of stats.numericSamples) {
      sampleCount += 1;
      if (Math.abs(value - mean) / standardDeviation > 3) outlierCount += 1;
    }
  }
  return sampleCount ? outlierCount / sampleCount : 0;
}

function maskForColumn(column) {
  if (/email/i.test(column)) return `${column} -> sha256_alias`;
  if (/(phone|mobile|tel)/i.test(column)) return `${column} -> region_bucket`;
  if (/(name|address|patient|customer|person|cardholder)/i.test(column)) return `${column} -> sealed_identifier`;
  return `${column} -> masked`;
}

function profileCsvUpload({ csvText, fileName }) {
  if (!fileName || !String(fileName).toLowerCase().match(/\.(csv|tsv)$/)) {
    throw new Error("Upload a .csv or .tsv file.");
  }
  if (!csvText || typeof csvText !== "string") {
    throw new Error("csvText is required.");
  }
  if (Buffer.byteLength(csvText, "utf8") > MAX_UPLOAD_BYTES) {
    throw new Error("CSV exceeds the 1.5 MB analysis limit. Use a representative sample file.");
  }

  const delimiter = detectDelimiter(csvText);
  const records = parse(csvText, {
    bom: true,
    columns: true,
    delimiter,
    relax_column_count: true,
    relax_quotes: true,
    skip_empty_lines: true,
    to: MAX_PROFILE_ROWS,
    trim: true,
  });
  if (!records.length) throw new Error("CSV must include a header and at least one data row.");

  const columns = Object.keys(records[0]);
  if (columns.length < 2) throw new Error("CSV must include at least two columns.");

  const totalCells = Math.max(1, records.length * columns.length);
  const seenRows = new Set();
  const statsByColumn = new Map(
    columns.map((column) => [
      column,
      { nonEmpty: 0, numeric: 0, invalidNumeric: 0, numericSamples: [], unique: new Set(), values: [] },
    ])
  );
  let missingCells = 0;
  let duplicateRows = 0;
  let numericCells = 0;

  for (const row of records) {
    const rowKey = JSON.stringify(row);
    if (seenRows.has(rowKey)) duplicateRows += 1;
    else seenRows.add(rowKey);

    for (const column of columns) {
      const stats = statsByColumn.get(column);
      const value = row[column];
      if (value === null || value === undefined || String(value).trim() === "") {
        missingCells += 1;
        continue;
      }
      const text = String(value).trim();
      stats.nonEmpty += 1;
      stats.values.push(text);
      if (stats.unique.size < MAX_PROFILE_ROWS) stats.unique.add(text);
      if (isNumeric(text)) {
        numericCells += 1;
        stats.numeric += 1;
        if (stats.numericSamples.length < 400) stats.numericSamples.push(Number(text));
      }
    }
  }

  let invalidNumericCells = 0;
  for (const stats of statsByColumn.values()) {
    if (!stats.nonEmpty || stats.numeric / stats.nonEmpty < 0.6 || stats.numeric / stats.nonEmpty === 1) continue;
    stats.invalidNumeric = stats.nonEmpty - stats.numeric;
    invalidNumericCells += stats.invalidNumeric;
  }

  const piiPattern = /(email|phone|mobile|tel|name|address|gender|age|income|patient|person|neighbour|customer|cardholder|race|marital)/i;
  const idPattern = /(id|uuid|email|phone|mobile|customer|patient|person|invoice|transaction|cardholder)/i;
  const timestampPattern = /(date|time|day|hour|scheduled)/i;
  const piiFields = columns.filter((column) => piiPattern.test(column));
  const highCardinalityColumns = [...statsByColumn.values()].filter(
    (stats) => stats.nonEmpty && stats.unique.size / stats.nonEmpty > 0.85
  ).length;
  const targetStats =
    [...statsByColumn.entries()]
      .filter(([, stats]) => stats.unique.size > 1 && stats.unique.size <= Math.max(12, records.length * 0.15))
      .at(-1)?.[1] || null;
  const duplicateHeaders = columns.length - new Set(columns.map((column) => column.toLowerCase())).size;
  const profile = {
    datasetId: `upload:${fileName}`,
    category: "uploaded_csv",
    rowCount: records.length,
    columnCount: columns.length,
    numericRatio: numericCells / Math.max(1, totalCells - missingCells),
    categoricalRatio: 1 - numericCells / Math.max(1, totalCells - missingCells),
    missingRate: missingCells / totalCells,
    duplicateRate: duplicateRows / records.length,
    outlierRate: outlierRate(statsByColumn),
    highCardinalityRatio: highCardinalityColumns / columns.length,
    piiLikeColumnCount: piiFields.length,
    idLikeColumnCount: columns.filter((column) => idPattern.test(column)).length,
    timestampColumnCount: columns.filter((column) => timestampPattern.test(column)).length,
    targetEntropy: targetStats ? entropy(targetStats.values) : 0.5,
    schemaDriftScore: clamp(duplicateHeaders / columns.length),
    invalidValueRate: invalidNumericCells / Math.max(1, totalCells - missingCells),
  };

  return {
    fileName,
    rowCount: records.length,
    detectedColumns: columns,
    piiFields,
    maskedFields: piiFields.map(maskForColumn),
    profile,
  };
}

module.exports = {
  MAX_UPLOAD_BYTES,
  MAX_PROFILE_ROWS,
  profileCsvUpload,
};

