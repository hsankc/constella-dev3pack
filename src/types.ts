export type ViewKey =
  | "overview"
  | "owner"
  | "upload"
  | "capsule"
  | "marketplace"
  | "vault"
  | "proofs"
  | "dossier"
  | "payouts"
  | "profile";

export type CapsuleStatus = "draft" | "reviewed" | "listed" | "paid";

export interface SelectiveDisclosure {
  disclosed: string[];
  sealed: string[];
}

export interface PrivacyCapabilities {
  protocol: string;
  protocolVersion: number;
  network: string;
  poseidonHostFunctions: string;
  poseidonRustSdk: string;
  contractAdapter: string;
  commitmentScheme: string;
  verifierState: string;
  fullZkVerifier: string;
  rawDataOnChain: boolean;
}

export type PaymentSettlementMode = "solana-devnet-payment" | "demo-labeled" | "private-pool-demo-labeled";


export interface PrivacyState {
  protocol: string;
  protocolVersion: number;
  network: string;
  commitmentScheme: string;
  commitment: string;
  commitmentInputCount: number;
  hostFunctions: string;
  contractAdapter: string;
  verifierState: string;
  hashes: {
    dataset: string;
    consent: string;
    schema: string;
    nullifier: string;
    salt: string;
  };
  selectiveDisclosure: SelectiveDisclosure;
  threatModel: string[];
}

export interface PrivacyVerification {
  capsuleId: string;
  verified: boolean;
  reason: string;
  commitment: string;
  capabilities: PrivacyCapabilities;
}

export interface PaymentIntent {
  id: string;
  capsuleId: string;
  buyer: string;
  amount: string;
  asset: "SOL";
  assetType: "native";
  network: string;
  networkPassphrase: string;
  receiver: string;
  memo: string;
  settlement: "native-sol-classic-payment";
  x402Resource: string;
  verifyEndpoint: string;
  issuedAt: string;
  expiresAt: string;
  rawDataAfterPayment: "not_disclosed";
}

export interface PaymentVerification {
  verified: boolean;
  reason: string;
  settlementMode: PaymentSettlementMode;
  txHash: string;
}

export interface PaymentReceipt {
  intentId?: string;
  amount?: string;
  asset?: string;
  receiver?: string;
  memo?: string;
  network?: string;
  settlementMode?: PaymentSettlementMode;
  verifiedAt?: string;
  accessTxHash?: string;
  buyer?: string;
  privacy?: Capsule["paymentPrivacy"] | null;
  rawDataAfterPayment?: "not_disclosed";
}

export interface ModelProfile {
  datasetId: string;
  category: string;
  rowCount: number;
  columnCount: number;
  numericRatio: number;
  categoricalRatio: number;
  missingRate: number;
  duplicateRate: number;
  outlierRate: number;
  highCardinalityRatio: number;
  piiLikeColumnCount: number;
  idLikeColumnCount: number;
  timestampColumnCount: number;
  targetEntropy: number;
  schemaDriftScore: number;
  invalidValueRate: number;
}

export interface ModelReview {
  modelVersion: string;
  trainingStatus: "trained" | "not-trained";
  trainedAt?: string;
  authenticityScore: number;
  predictedLabel: "trusted" | "suspicious" | "untrained";
  qualityBand: "high" | "review" | "risk" | "untrained";
  rawModelProbability?: number;
  calibrationPolicy?: string;
  riskFlags: string[];
  profile: ModelProfile;
}

export interface AuthenticityModelCard {
  modelVersion: string;
  trainingStatus: "trained" | "not-trained";
  trainedAt?: string;
  artifactHash?: string;
  library?: string;
  csvParser?: string;
  intendedModel: string;
  currentInsightMode: string;
  rawTrainingDataShared: boolean;
  datasetCount: number;
  profileCount?: number;
  categories: string[];
  trainingSamples?: number;
  testSamples?: number;
  metrics?: {
    accuracy: number;
    precision: number;
    recall: number;
    f1: number;
    confusionMatrix: {
      truePositive: number;
      trueNegative: number;
      falsePositive: number;
      falseNegative: number;
    };
  } | null;
  featureImportance?: { feature: string; importance: number }[];
  limitations?: string[];
  capsuleModelReview?: ModelReview | null;
}

export type AgentActionType =
  | "privacy_review"
  | "price_recommendation"
  | "listing_prepare"
  | "access_grant"
  | "payout_batch";

export interface AgentDecision {
  status: "approved" | "prepared" | "executed" | "blocked" | "owner_review_required";
  confidence: number;
  reasons: string[];
  safeguards: string[];
  stateChanges: string[];
}

export interface AgentPolicy {
  version: string;
  autonomyModel: string;
  paymentAsset: "SOL";
  rawDataAccess: false;
  allowedActions: AgentActionType[];
  pricing: {
    minSol: number;
    maxSol: number;
    maxAutomaticDeltaPercent: number;
  };
  privacy: {
    minimumListingPrivacyScore: number;
    minimumQualityScore: number;
    sealedFields: string[];
  };
  access: {
    requiresPaidState: boolean;
    requiresTxHash: boolean;
    rawDataAfterPayment: "not_disclosed";
  };
  payout: {
    dailyCapSol: number;
    contributorPoolPercent: number;
    protocolFeePercent: number;
    agentVerificationFeePercent: number;
  };
  safeguards: string[];
}

export interface Capsule {
  id: string;
  title: string;
  category: string;
  owner: string;
  status: CapsuleStatus;
  price: number;
  qualityScore: number;
  privacyScore: number;
  modelReview?: ModelReview;
  contributors: number;
  commitment: string;
  metadataHash: string;
  licenseHash: string;
  txHash: string;
  chainAnchor?: {
    mode: "submitted" | "skipped";
    network?: string;
    contractId?: string;
    operator?: string;
    capsuleIdHex?: string;
    metadataHashHex?: string;
    licenseHashHex?: string;
    txHash?: string;
    explorerUrl?: string;
    reason?: string;
  };
  accessTxHash?: string;
  accessBuyer?: string;
  paymentIntentId?: string;
  paymentAsset?: string;
  paymentAmount?: string;
  paymentReceiver?: string;
  paymentMemo?: string;
  paymentNetwork?: string;
  paymentSettlementMode?: PaymentSettlementMode;
  paymentPrivacy?: {
    mode: "experimental-private-pool";
    provider: string;
    audited: false;
    proofStatus: "labeled-demo-receipt";
    poolContractId: string;
    publicBoundary: string[];
    privateBoundary: string[];
  };
  paymentVerifiedAt?: string;
  createdAt: string;
  buyerAccess: boolean;
  payoutPool: number;
  privacy: PrivacyState;
  agentAccessGrantPreparedAt?: string;
  agentAccessPolicy?: string;
  agentGuardrails?: string[];
  agentLastAction?: AgentActionType;
  agentListingPolicy?: string;
  agentListingPreparedAt?: string;
  agentPayoutBatchId?: string;
  agentPayoutPreparedAt?: string;
  agentPriceRange?: number[];
  agentPricingRationale?: string;
  agentPrivacyReviewedAt?: string;
  agentRiskLevel?: string;
  agentSuggestedPrice?: number;
}

export interface AnalysisResult {
  fileName: string;
  rowCount: number;
  detectedColumns: string[];
  piiFields: string[];
  maskedFields: string[];
  qualityScore: number;
  privacyScore: number;
  suggestedPrice: number;
  consentFlags: string[];
  commitmentPreview: string;
  modelReview?: ModelReview;
  profileSource?: string;
  profile?: ModelProfile;
  privacyReview: PrivacyState;
}

export interface ExtensionInterestEvent {
  capturedAt: string;
  sourceDomain: string;
  category: string;
  action: "product_view";
  productLabel: string;
  priceBand: string;
}

export interface AgentEvent {
  id: string;
  agent: "Privacy Agent" | "Payment Agent" | "Payout Agent";
  action: string;
  status: "prepared" | "executed" | "blocked";
  detail: string;
  time: string;
  actionType?: AgentActionType;
  decisionStatus?: AgentDecision["status"];
  safeguards?: string[];
  stateChanges?: string[];
}

export interface AgentActionResponse {
  kind?: "ok" | "blocked";
  actionType: AgentActionType;
  event: AgentEvent;
  auditLog: AgentEvent[];
  decision: AgentDecision;
  capsule?: Capsule | null;
  payoutSummary?: PayoutSummary;
}

export interface ApiHealth {
  ok: boolean;
  service: string;
  phase: string;
  version: string;
  endpoints: string[];
}

export interface DossierData {
  dossierId?: string;
  version?: string;
  phase?: string;
  issuedAt?: string;
  capsuleId: string;
  consentSummary: string;
  maskingReport: string;
  commitment: string;
  licenseHash: string;
  txHash: string;
  threatModel: string;
  privacy: PrivacyState;
  privacyTechnique: string;
  selectiveDisclosure: SelectiveDisclosure;
  paymentReceipt?: PaymentReceipt | null;
  subject?: {
    capsuleId: string;
    title: string;
    category: string;
    owner: string;
    status: CapsuleStatus;
    priceSol: number;
    contributors: number;
    qualityScore: number;
    privacyScore: number;
    createdAt: string;
  };
  consent?: {
    version: string;
    flags: string[];
    allowedUses: string[];
    deniedUses: string[];
    rawDataAccess: boolean;
  };
  masking?: {
    piiFields: string[];
    maskedFields: string[];
    directIdentifiersRemoved: boolean;
    rawRowsReturned: boolean;
  };
  privacyProof?: {
    protocol: string;
    protocolVersion: number;
    network: string;
    commitmentScheme: string;
    commitment: string;
    verifierState: string;
    contractAdapter: string;
    hiddenFrom: string[];
    hiddenFields: string[];
    disclosedFields: string[];
    rawDataOnChain: boolean;
    fullZkVerifier: string;
    threatModel: string[];
  };
  license?: {
    licenseHash: string;
    metadataHash: string;
    buyerRights: string[];
    restrictions: string[];
    rawExportAllowed: boolean;
    resaleAllowed: boolean;
    expires: string;
  };
  solanaProof?: {
    network: string;
    registryContractId: string;
    registryExplorerUrl: string;
    capsuleTxHash: string;
    accessTxHash: string | null;
    paymentReceiver: string;
    paymentMemo: string | null;
    paymentAsset: "SOL";
    paymentPrivacy?: Capsule["paymentPrivacy"] | null;
  };
  agentAudit?: {
    policyVersion: string;
    rawDataAccess: boolean;
    events: AgentEvent[];
    summary: string;
  };
  payout?: PayoutSummary;
  modelCard?: AuthenticityModelCard;
  verificationChecklist?: { label: string; passed: boolean }[];
  limitations?: string[];
  export?: {
    fileName: string;
    printableTitle: string;
    mimeType: string;
  };
}

export interface ContributorShare {
  contributorId: string;
  label: string;
  contributorCount: number;
  contributionScore: number;
  scoreInputs: {
    qualityScore: number;
    privacyScore: number;
    cohortMultiplier: number;
    paidAccessBonus: number;
  };
  payoutAmountSol: number;
  payoutPercent: number;
  status: "prepared" | "paid" | "forecast";
  capsuleId?: string;
  collectiveId?: string;
}

export interface CollectiveCapsulePayout {
  collectiveId: string;
  capsuleId: string;
  title: string;
  category: string;
  status: "payable" | "forecast";
  contributorCount: number;
  qualityScore: number;
  privacyScore: number;
  saleAmountSol: number;
  payoutPool: number;
  revenueSplit: {
    saleAmount: number;
    contributorPool: number;
    protocolFee: number;
    agentVerificationFee: number;
  };
  contributorShares: ContributorShare[];
  payoutEvent: {
    eventId: string;
    contractEvent: string;
    registryContractId: string;
    network: string;
    txHash: string;
    source: "paid-access" | "forecast-from-listing-price";
  };
  safeguards: string[];
}

export interface PayoutSummary {
  prepared: boolean;
  eventId: string;
  phase?: string;
  batchId?: string;
  batchStatus?: "prepared" | "paid";
  asset?: "SOL";
  settlementNetwork?: string;
  payoutPool: number;
  saleVolumeSol?: number;
  contributorCount?: number;
  collectiveCount?: number;
  contributorPoolPercent: number;
  protocolFeePercent: number;
  agentVerificationFeePercent: number;
  dailyCapSol?: number;
  contractEvent?: string;
  registryContractId?: string;
  collectiveCapsules?: CollectiveCapsulePayout[];
  topContributors?: ContributorShare[];
  payoutBatches?: {
    batchId: string;
    eventId: string;
    status: "prepared" | "paid";
    collectiveCount: number;
    contributorCount: number;
    payoutPool: number;
    asset: "SOL";
    preparedAt: string;
  }[];
  safeguards?: string[];
}

export interface AnchorRegistryDeployment {
  contractId: string;
  status: "pending" | "deployed";
  network: "devnet";
  deployTxHash?: string;
  explorerUrl: string;
  events: string[];
}
