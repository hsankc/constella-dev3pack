const reviews = new Map();
const { addAuditEvent } = require("../data/store.cjs");
const { createPrivacyReview } = require("./privacy.cjs");
const { profileCsvUpload } = require("../ml/csv-profile.cjs");
const { scoreAnalysis } = require("./models.cjs");
const { nowTime } = require("../utils/hash.cjs");

function analyzeUpload(body, options = {}) {
  const uploaded = profileCsvUpload(body);
  const modelReview = scoreAnalysis({ modelProfile: uploaded.profile });
  const qualityScore = Math.round(
    Math.max(0, 100 - uploaded.profile.missingRate * 110 - uploaded.profile.duplicateRate * 80 - uploaded.profile.invalidValueRate * 130)
  );
  const privacyScore = Math.max(72, 98 - uploaded.piiFields.length * 2);
  const analysisBase = {
    ...uploaded,
    qualityScore: Math.round(qualityScore * 0.7 + modelReview.authenticityScore * 0.3),
    privacyScore,
    suggestedPrice: Math.max(10, Math.round(18 + Math.log10(uploaded.rowCount + 10) * 8 + qualityScore * 0.12)) / 1000,
    consentFlags: ["ALLOW_AGGREGATE_INSIGHT", "ALLOW_RESEARCH_USE", "DENY_RAW_DATA_ACCESS"],
    profileSource: options.profileSource || "uploaded-csv",
  };
  const privacyReview = createPrivacyReview(analysisBase);
  const analysis = { ...analysisBase, commitmentPreview: privacyReview.commitment, modelReview, privacyReview };
  const audit = {
    id: `EVT-API-${Date.now()}`,
    agent: "Privacy Agent",
    action: options.auditAction || "CSV privacy review executed",
    status: "executed",
    detail:
      options.auditDetail ||
      `${uploaded.fileName} profiled without storing raw rows. PII masking, selective disclosure, Poseidon commitment preview, and trained random forest quality signal prepared.`,
    time: nowTime(),
  };

  reviews.set(analysis.commitmentPreview,analysis);
  if (reviews.size>500) reviews.delete(reviews.keys().next().value);
  addAuditEvent(audit);

  return {
    analysis,
    audit: {
      agent: audit.agent,
      action: audit.action,
      safeguards: [
        "PII masking",
        "raw data denied",
        "consent hash prepared",
        "salt and nullifier preimages sealed",
        "random forest score is a bounded quality signal",
      ],
    },
  };
}

module.exports = {
  analyzeUpload,
  findReview: commitment=>reviews.get(commitment),
};
