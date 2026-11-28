const { agentPolicy, privacy, service, anchor, solana } = require("../config.cjs");
const { readJsonBody } = require("../http/body.cjs");
const { badRequest, forbidden, notFound, writeJson } = require("../http/respond.cjs");
const { executeAgentAction, getAgentPolicies } = require("../services/agents.cjs");
const { confirmCapsule, createCapsule, listCapsules, listMarketplaceCapsules } = require("../services/capsules.cjs");
const { getDossier } = require("../services/dossiers.cjs");
const { getInsightReport } = require("../services/insights.cjs");
const { getAuthenticityModelStatus } = require("../services/models.cjs");
const { createX402PaymentIntent, verifyX402Payment } = require("../services/payments.cjs");
const { getCapsulePayout, getPayoutSummary } = require("../services/payouts.cjs");
const { findCapsule, listAuditLog } = require("../data/store.cjs");
const { getPrivacyCapabilities, verifyCapsulePrivacyState } = require("../services/privacy.cjs");
const { analyzeUpload } = require("../services/uploads.cjs");
const { consumeExtensionImport, createExtensionImport } = require("../services/extension-imports.cjs");

const endpoints = [
  "GET /api/health",
  "GET /api/config",
  "GET /api/contracts/registry",
  "GET /api/privacy/capabilities",
  "GET /api/privacy/capsules/:capsuleId",
  "POST /api/privacy/commitments/verify",
  "GET /api/models/authenticity",
  "POST /api/uploads/analyze",
  "POST /api/extension-imports",
  "GET /api/extension-imports/:importId",
  "POST /api/capsules",
  "GET /api/capsules",
  "GET /api/marketplace",
  "GET /api/insights/:capsuleId/report",
  "POST /api/payments/x402/intent",
  "POST /api/payments/x402/verify",
  "GET /api/agents/policies",
  "GET /api/agents/audit",
  "POST /api/agents/:agentId/actions",
  "GET /api/dossiers/:capsuleId",
  "GET /api/payouts",
  "GET /api/payouts/:capsuleId",
];

async function handleApiRequest(req, res, url) {
  const method = req.method || "GET";

  if (method === "GET" && url.pathname === "/api/health") {
    writeJson(res, 200, {
      ok: true,
      service: service.name,
      phase: service.phase,
      version: service.version,
      endpoints,
    });
    return true;
  }

  if (method === "GET" && url.pathname === "/api/config") {
    writeJson(res, 200, {
      solana,
      anchor,
      privacy,
      x402: {
        reportGate: "GET /api/insights/:capsuleId/report",
        intentEndpoint: "POST /api/payments/x402/intent",
        verifyEndpoint: "POST /api/payments/x402/verify",
        currentMode: "phase-14-wallet-devnet-native-sol-gate",
        demoProofs: "disabled-for-web-app",
      },
      agentPolicy,
    });
    return true;
  }

  if (method === "GET" && url.pathname === "/api/contracts/registry") {
    writeJson(res, 200, anchor.registry);
    return true;
  }

  if (method === "GET" && url.pathname === "/api/privacy/capabilities") {
    writeJson(res, 200, getPrivacyCapabilities());
    return true;
  }

  const privacyCapsuleMatch = url.pathname.match(/^\/api\/privacy\/capsules\/([^/]+)$/);
  if (method === "GET" && privacyCapsuleMatch) {
    const capsule = findCapsule(decodeURIComponent(privacyCapsuleMatch[1]));
    if (!capsule) {
      notFound(res);
      return true;
    }
    writeJson(res, 200, {
      privacy: capsule.privacy,
      verification: verifyCapsulePrivacyState(capsule),
    });
    return true;
  }

  if (method === "POST" && url.pathname === "/api/privacy/commitments/verify") {
    const body = await readJsonBody(req);
    if (!body.capsuleId) {
      badRequest(res, "capsuleId is required.");
      return true;
    }
    const capsule = findCapsule(body.capsuleId);
    if (!capsule) {
      notFound(res);
      return true;
    }
    writeJson(res, 200, {
      verification: verifyCapsulePrivacyState(capsule),
    });
    return true;
  }

  if (method === "GET" && url.pathname === "/api/models/authenticity") {
    writeJson(res, 200, getAuthenticityModelStatus());
    return true;
  }

  if (method === "POST" && url.pathname === "/api/uploads/analyze") {
    const body = await readJsonBody(req);
    writeJson(res, 200, analyzeUpload(body));
    return true;
  }

  if (method === "POST" && url.pathname === "/api/extension-imports") {
    const body = await readJsonBody(req);
    const result = createExtensionImport(body);
    if (result.kind === "bad-request") {
      badRequest(res, result.message);
      return true;
    }
    writeJson(res, 201, { import: result.import });
    return true;
  }

  const extensionImportMatch = url.pathname.match(/^\/api\/extension-imports\/([^/]+)$/);
  if (method === "GET" && extensionImportMatch) {
    const result = consumeExtensionImport(decodeURIComponent(extensionImportMatch[1]));
    if (result.kind === "expired") {
      writeJson(res, 410, {
        error: {
          code: "IMPORT_EXPIRED",
          message: "This extension import expired. Transfer the local browser-interest events again.",
          recoveryAction: "Open the Constella extension popup and transfer the locally captured events again.",
        },
      });
      return true;
    }
    if (result.kind === "missing") {
      notFound(res);
      return true;
    }
    writeJson(res, 200, { analysis: result.analysis });
    return true;
  }

  if (method === "POST" && url.pathname === "/api/capsules") {
    const body = await readJsonBody(req);
    writeJson(res, 201, { capsule: await createCapsule(body) });
    return true;
  }

  if (method === "POST" && url.pathname === "/api/capsules/confirm") {
    const {id,signature} = await readJsonBody(req);
    writeJson(res,200,{capsule:await confirmCapsule(id,signature)});
    return true;
  }

  if (method === "GET" && url.pathname === "/api/capsules") {
    writeJson(res, 200, { capsules: listCapsules() });
    return true;
  }

  if (method === "GET" && url.pathname === "/api/marketplace") {
    writeJson(res, 200, { capsules: listMarketplaceCapsules() });
    return true;
  }

  const insightMatch = url.pathname.match(/^\/api\/insights\/([^/]+)\/report$/);
  if (method === "GET" && insightMatch) {
    const result = getInsightReport(decodeURIComponent(insightMatch[1]),req.headers.authorization);
    if (result.kind === "missing") {
      notFound(res);
      return true;
    }

    if (result.kind === "locked") {
      writeJson(res, 402, {
        error: {
          code: "PAYMENT_REQUIRED",
          message: "x402 payment is required before the report can be returned.",
          recoveryAction: "Call POST /api/payments/x402/intent, pay native SOL, then verify with POST /api/payments/x402/verify.",
        },
        payment: result.payment,
      });
      return true;
    }

    writeJson(res, 200, { report: result.report });
    return true;
  }

  if (method === "POST" && url.pathname === "/api/payments/x402/intent") {
    const body = await readJsonBody(req);
    const result = createX402PaymentIntent(body);
    if (result.kind === "bad-request") {
      badRequest(res, result.message);
      return true;
    }
    if (result.kind === "missing") {
      notFound(res);
      return true;
    }
    writeJson(res, 201, { paymentIntent: result.paymentIntent });
    return true;
  }

  if (method === "POST" && url.pathname === "/api/payments/x402/verify") {
    const body = await readJsonBody(req);
    const result = await verifyX402Payment(body);
    if (result.kind === "bad-request") {
      badRequest(res, result.message);
      return true;
    }
    if (result.kind === "missing") {
      notFound(res);
      return true;
    }
    writeJson(res, 200, {
      paymentIntent: result.paymentIntent,
      paymentState: result.paymentState,
      verification: result.verification,
    });
    return true;
  }

  if (method === "GET" && url.pathname === "/api/agents/policies") {
    writeJson(res, 200, getAgentPolicies());
    return true;
  }

  if (method === "GET" && url.pathname === "/api/agents/audit") {
    writeJson(res, 200, { auditLog: listAuditLog() });
    return true;
  }

  const agentMatch = url.pathname.match(/^\/api\/agents\/([^/]+)\/actions$/);
  if (method === "POST" && agentMatch) {
    const body = await readJsonBody(req);
    const result = executeAgentAction(decodeURIComponent(agentMatch[1]), body);
    if (result.kind === "forbidden") {
      forbidden(res, `Agent action ${result.actionType} is not allowlisted.`);
      return true;
    }
    if (result.kind === "bad-request") {
      badRequest(res, result.message);
      return true;
    }
    if (result.kind === "missing") {
      notFound(res);
      return true;
    }
    if (result.kind === "blocked") {
      writeJson(res, 409, {
        error: {
          code: "AGENT_ACTION_BLOCKED",
          message: result.event.detail,
          recoveryAction: "Satisfy the listed safeguards before retrying this agent action.",
        },
        result,
      });
      return true;
    }
    writeJson(res, 200, {
      event: result.event,
      auditLog: result.auditLog,
      decision: result.decision,
      capsule: result.capsule,
      payoutSummary: result.payoutSummary,
    });
    return true;
  }

  const dossierMatch = url.pathname.match(/^\/api\/dossiers\/([^/]+)$/);
  if (method === "GET" && dossierMatch) {
    const dossier = getDossier(decodeURIComponent(dossierMatch[1]));
    if (!dossier) {
      notFound(res);
      return true;
    }
    writeJson(res, 200, { dossier });
    return true;
  }

  if (method === "GET" && url.pathname === "/api/payouts") {
    writeJson(res, 200, getPayoutSummary());
    return true;
  }

  const payoutMatch = url.pathname.match(/^\/api\/payouts\/([^/]+)$/);
  if (method === "GET" && payoutMatch) {
    const payout = getCapsulePayout(decodeURIComponent(payoutMatch[1]));
    if (!payout) {
      notFound(res);
      return true;
    }
    writeJson(res, 200, { payout });
    return true;
  }

  return false;
}

module.exports = {
  handleApiRequest,
};
