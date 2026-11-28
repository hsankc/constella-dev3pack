import type {
  AgentActionResponse,
  AgentEvent,
  AgentPolicy,
  AnalysisResult,
  ApiHealth,
  Capsule,
  DossierData,
  PaymentIntent,
  PaymentVerification,
  PayoutSummary,
  PrivacyCapabilities,
  PrivacyState,
  PrivacyVerification,
  AnchorRegistryDeployment,
} from "./types";

const API_BASE = import.meta.env.VITE_CONSTELLA_API_BASE ?? (["localhost", "127.0.0.1"].includes(location.hostname) ? "http://127.0.0.1:8797" : import.meta.env.BASE_URL.replace(/\/$/, ""));
const CLIENT_HEADER = { "X-Constella-Client": "web-app" };

async function postJson<T>(path: string, body: unknown): Promise<T | null> {
  try {
    const response = await fetch(`${API_BASE}${path}`, {
      method: "POST",
      headers: { "Content-Type": "application/json", ...CLIENT_HEADER },
      body: JSON.stringify(body),
    });
    if (!response.ok) return null;
    return (await response.json()) as T;
  } catch {
    return null;
  }
}

async function getJson<T>(path: string): Promise<T | null> {
  try {
    const response = await fetch(`${API_BASE}${path}`, { headers: CLIENT_HEADER });
    if (!response.ok) return null;
    return (await response.json()) as T;
  } catch {
    return null;
  }
}

async function postJsonWithStatus<T>(path: string, body: unknown): Promise<{ body: T | null; status: number }> {
  try {
    const response = await fetch(`${API_BASE}${path}`, {
      method: "POST",
      headers: { "Content-Type": "application/json", ...CLIENT_HEADER },
      body: JSON.stringify(body),
    });
    const text = await response.text();
    return { body: text ? (JSON.parse(text) as T) : null, status: response.status };
  } catch {
    return { body: null, status: 0 };
  }
}

export async function analyzeCsvUpload({ fileName, csvText }: { fileName: string; csvText: string }): Promise<AnalysisResult> {
  const apiResult = await postJson<{ analysis: AnalysisResult }>("/api/uploads/analyze", { fileName, csvText });
  if (!apiResult?.analysis) throw new Error("CSV analysis API is unavailable or rejected the file.");
  return apiResult.analysis;
}

export async function fetchExtensionImport(importId: string): Promise<AnalysisResult> {
  const response = await fetch(`${API_BASE}/api/extension-imports/${encodeURIComponent(importId)}`, { headers: CLIENT_HEADER });
  const payload = (await response.json().catch(() => ({}))) as {
    analysis?: AnalysisResult;
    error?: { message?: string };
  };
  if (!response.ok || !payload.analysis) {
    throw new Error(payload.error?.message || "The browser connector import is unavailable. Transfer the local events again.");
  }
  return payload.analysis;
}

export async function fetchApiHealth(): Promise<ApiHealth | null> {
  return getJson<ApiHealth>("/api/health");
}

export async function fetchAnchorRegistry(): Promise<AnchorRegistryDeployment | null> {
  return getJson<AnchorRegistryDeployment>("/api/contracts/registry");
}

export async function fetchPrivacyCapabilities(): Promise<PrivacyCapabilities | null> {
  return getJson<PrivacyCapabilities>("/api/privacy/capabilities");
}

export async function fetchAgentPolicies(): Promise<AgentPolicy | null> {
  const apiResult = await getJson<{ policy: AgentPolicy }>("/api/agents/policies");
  return apiResult?.policy ?? null;
}

export async function fetchAgentAuditLog(): Promise<AgentEvent[]> {
  const apiResult = await getJson<{ auditLog: AgentEvent[] }>("/api/agents/audit");
  return apiResult?.auditLog ?? [];
}

export async function fetchCapsulePrivacy(
  capsule: Capsule
): Promise<{ privacy: PrivacyState; verification: PrivacyVerification } | null> {
  return getJson<{ privacy: PrivacyState; verification: PrivacyVerification }>(`/api/privacy/capsules/${capsule.id}`);
}

export async function fetchCapsules(): Promise<Capsule[]> {
  const apiResult = await getJson<{ capsules: Capsule[] }>("/api/capsules");
  return apiResult?.capsules ?? [];
}

export async function fetchMarketplaceCapsules(): Promise<Capsule[]> {
  const apiResult = await getJson<{ capsules: Capsule[] }>("/api/marketplace");
  return apiResult?.capsules ?? [];
}

export async function createCapsuleDraft({
  analysis,
  wallet,
  sequence,
}: {
  analysis: AnalysisResult;
  wallet: string;
  sequence: number;
}): Promise<Capsule> {
  const apiResult = await postJson<{ capsule: Capsule }>("/api/capsules", { analysis, wallet, sequence });
  if (!apiResult?.capsule) throw new Error("Capsule API is unavailable. The capsule was not created.");
  const draft = apiResult.capsule;
  const {walletClient} = await import("./solana");
  const {terms} = await import("../client/registry");
  const {getRegisterCapsuleInstructionAsync} = await import("../client/gen/src/generated");
  const owner = walletClient.identity;
  if (owner.address !== wallet) throw new Error("Wallet changed before registration.");
  const ix = await getRegisterCapsuleInstructionAsync({...await terms(draft),owner});
  const sent = await walletClient.sendTransaction([ix]);
  const confirmed = await postJson<{capsule:Capsule}>("/api/capsules/confirm",{id:draft.id,signature:sent.context.signature});
  if (!confirmed) throw new Error("Registration awaiting confirmation: "+sent.context.signature);
  return confirmed.capsule;
}

export async function verifyX402Payment(
  capsule: Capsule,
  buyer: string,
  proof: {
    paymentIntentId?: string;
    txHash?: string;
    settlementMode?: "solana-devnet-payment" | "demo-labeled";
    demo?: boolean;
  } = {}
): Promise<
  Pick<
    Capsule,
    | "status"
    | "buyerAccess"
    | "accessTxHash"
    | "accessBuyer"
    | "paymentIntentId"
    | "paymentAsset"
    | "paymentAmount"
    | "paymentReceiver"
    | "paymentMemo"
    | "paymentNetwork"
    | "paymentSettlementMode"
    | "paymentVerifiedAt"
  >
> {
  const apiResult = await postJson<{
    paymentState: Pick<
      Capsule,
      | "status"
      | "buyerAccess"
      | "accessTxHash"
      | "accessBuyer"
      | "paymentIntentId"
      | "paymentAsset"
      | "paymentAmount"
      | "paymentReceiver"
      | "paymentMemo"
      | "paymentNetwork"
      | "paymentSettlementMode"
      | "paymentVerifiedAt"
    >;
    verification: PaymentVerification;
  }>("/api/payments/x402/verify", { capsuleId: capsule.id, amount: capsule.price, asset: "SOL", buyer, ...proof });
  if (!apiResult?.paymentState) throw new Error("x402 payment verification API is unavailable.");
  return apiResult.paymentState;
}

export async function createX402PaymentIntent(capsule: Capsule, buyer: string): Promise<PaymentIntent | null> {
  const apiResult = await postJson<{ paymentIntent: PaymentIntent }>("/api/payments/x402/intent", {
    capsuleId: capsule.id,
    buyer,
    resumeId:localStorage.getItem(orderKey(capsule.id,buyer)),
  });
  if (apiResult?.paymentIntent) localStorage.setItem(orderKey(capsule.id,buyer),apiResult.paymentIntent.id);
  return apiResult?.paymentIntent ?? null;
}

export function orderKey(id:string,buyer:string) { return "constella:order:"+id+":"+buyer; }
export type Insight = {capsuleId:string;qualityScore:number;privacyScore:number;authenticityScore:number;accessBuyer:string;accessTxHash:string};
export async function fetchLicensedReport(id:string,buyer:string):Promise<Insight|null> {
  const token = localStorage.getItem(orderKey(id,buyer));
  if (!token) return null;
  const res = await fetch(API_BASE+"/api/insights/"+encodeURIComponent(id)+"/report",{headers:{Authorization:"Bearer "+token}});
  if (!res.ok) return null;
  const {report} = await res.json();
  return report.accessBuyer===buyer ? report : null;
}
export async function preparePayoutBatch(): Promise<{ prepared: true; eventId: string }> {
  const apiResult = await getJson<{ eventId: string }>("/api/payouts");
  if (!apiResult?.eventId) throw new Error("Payout API is unavailable.");
  return { prepared: true, eventId: apiResult.eventId };
}

export async function runAgentAction({
  actionType,
  agent,
  agentId,
  apply = false,
  capsuleId,
}: {
  actionType: AgentActionResponse["actionType"];
  agent?: AgentEvent["agent"];
  agentId: string;
  apply?: boolean;
  capsuleId?: string;
}): Promise<AgentActionResponse | null> {
  const apiResult = await postJsonWithStatus<AgentActionResponse | { result: AgentActionResponse; error?: unknown }>(
    `/api/agents/${agentId}/actions`,
    { actionType, agent, apply, capsuleId }
  );
  const body = apiResult.body;
  if (body && "result" in body && body.result) return body.result;
  if (body && "event" in body && body.event) return body as AgentActionResponse;
  return null;
}

export async function fetchDossier(capsule: Capsule): Promise<DossierData | null> {
  const apiResult = await getJson<{ dossier: DossierData }>(`/api/dossiers/${capsule.id}`);
  return apiResult?.dossier ?? null;
}

export async function fetchPayoutSummary(): Promise<PayoutSummary | null> {
  return getJson<PayoutSummary>("/api/payouts");
}
