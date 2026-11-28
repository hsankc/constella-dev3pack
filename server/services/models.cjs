const {
  buildDemoUploadProfile,
  getModelCard,
  scoreProfile,
} = require("../ml/authenticity.cjs");

function getAuthenticityModelStatus() {
  return {
    modelCard: getModelCard(),
    safeguards: [
      "Raw training rows stay local and are never returned by the API.",
      "Score is a quality/authenticity signal, not a legal verification certificate.",
      "Model probability is bounded by deterministic risk-flag calibration.",
    ],
  };
}

function scoreAnalysis(analysis) {
  return scoreProfile(analysis.modelProfile || buildDemoUploadProfile(analysis));
}

module.exports = {
  getAuthenticityModelStatus,
  scoreAnalysis,
};
