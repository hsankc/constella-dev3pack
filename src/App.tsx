import {fetchLicensedReport, orderKey, type Insight} from "./apiClient";
import { useEffect, useMemo, useState, type ComponentType, type FormEvent } from "react";
import {
  Activity,
  ArrowRight,
  BadgeCheck,
  BarChart3,
  BookOpenCheck,
  Boxes,
  BriefcaseBusiness,
  Check,
  ChevronRight,
  CircleDollarSign,
  Database,
  FileCheck2,
  Globe2,
  Home,
  LayoutDashboard,
  LockKeyhole,
  Menu,
  Moon,
  ShieldCheck,
  ShoppingBag,
  Sparkles,
  Sun,
  UserRound,
  WalletCards,
  X,
} from "lucide-react";
import {
  createX402PaymentIntent,
  createCapsuleDraft,
  fetchAgentAuditLog,
  fetchAgentPolicies,
  fetchApiHealth,
  fetchCapsulePrivacy,
  fetchCapsules,
  fetchDossier,
  fetchExtensionImport,
  fetchMarketplaceCapsules,
  fetchPayoutSummary,
  fetchPrivacyCapabilities,
  fetchAnchorRegistry,
  preparePayoutBatch,
  runAgentAction,
  verifyX402Payment,
} from "./apiClient";
import { demoBuyerWallet } from "./data";
import { useSolanaWallet } from "./hooks/useSolanaWallet";
import { useWalletBalance } from "./hooks/useWalletBalance";
import { sendPayment } from "./payments";
import { SOLANA_DEVNET, type WalletBalanceState } from "./solana";
import { pick, useUiPreferences, type Language } from "./uiPreferences";
import type {
  AgentActionResponse,
  AgentActionType,
  AgentEvent,
  AgentPolicy,
  AnalysisResult,
  Capsule,
  DossierData,
  PaymentIntent,
  PayoutSummary,
  PrivacyCapabilities,
  PrivacyVerification,
  AnchorRegistryDeployment,
  ViewKey,
} from "./types";

type ProductStage = "landing" | "auth" | "workspace";
type WorkspaceRole = "owner" | "buyer";
type AuthMode = "login" | "register";
type Icon = ComponentType<{ size?: number; strokeWidth?: number }>;
type AuthIntent = { mode: AuthMode; role: WorkspaceRole; inviteCode: string };

interface LocalProfile {
  inviteCode: string;
  joinedAt: string;
  referralCode: string;
  role: WorkspaceRole;
  wallet: string;
}

interface NavItem {
  key: ViewKey;
  trLabel: string;
  enLabel: string;
  eyebrow: string;
  icon: Icon;
}

const ownerNav: NavItem[] = [
  { key: "overview", trLabel: "Panel", enLabel: "Dashboard", eyebrow: "Contributor", icon: LayoutDashboard },
  { key: "owner", trLabel: "Kapsüllerim", enLabel: "Capsules", eyebrow: "Data", icon: Database },
  { key: "upload", trLabel: "Connector", enLabel: "Connector", eyebrow: "Consent", icon: Globe2 },
  { key: "payouts", trLabel: "Gelirler", enLabel: "Payouts", eyebrow: "Revenue", icon: CircleDollarSign },
  { key: "profile", trLabel: "Bilgilerim", enLabel: "Profile", eyebrow: "Account", icon: UserRound },
];

const buyerNav: NavItem[] = [
  { key: "overview", trLabel: "Panel", enLabel: "Dashboard", eyebrow: "Buyer", icon: LayoutDashboard },
  { key: "marketplace", trLabel: "İçgörü Pazarı", enLabel: "Insight Market", eyebrow: "Market", icon: ShoppingBag },
  { key: "vault", trLabel: "Raporlarım", enLabel: "Reports", eyebrow: "Access", icon: LockKeyhole },
  { key: "dossier", trLabel: "Lisanslarım", enLabel: "Licenses", eyebrow: "Licenses", icon: FileCheck2 },
  { key: "profile", trLabel: "Bilgilerim", enLabel: "Profile", eyebrow: "Account", icon: UserRound },
];

const contextualNav: Partial<Record<ViewKey, NavItem>> = {
  capsule: { key: "capsule", trLabel: "Kapsül Detayı", enLabel: "Capsule Detail", eyebrow: "Data", icon: Boxes },
  proofs: { key: "proofs", trLabel: "Doğrulama", enLabel: "Verification", eyebrow: "Proof", icon: ShieldCheck },
};

let extensionImportBootstrap: { importId: string; request: Promise<AnalysisResult> } | null = null;

function getExtensionImportBootstrap() {
  if (extensionImportBootstrap) return extensionImportBootstrap;
  const url = new URL(window.location.href);
  const importId = url.searchParams.get("extensionImport");
  if (!importId) return null;
  url.searchParams.delete("extensionImport");
  window.history.replaceState({}, "", url);
  extensionImportBootstrap = { importId, request: fetchExtensionImport(importId) };
  return extensionImportBootstrap;
}

function requestConnectorSettingsPanel() {
  return new Promise<boolean>((resolve) => {
    const requestId = `connector_${Date.now()}_${Math.random().toString(16).slice(2)}`;
    const timeout = window.setTimeout(() => {
      window.removeEventListener("message", onMessage);
      resolve(false);
    }, 900);

    function onMessage(event: MessageEvent) {
      if (event.source !== window || event.origin !== window.location.origin) return;
      const message = event.data as {
        source?: string;
        type?: string;
        requestId?: string;
        response?: { ok?: boolean };
      };
      if (
        message?.source !== "constella-extension" ||
        message.type !== "CONSTELLA_CONNECTOR_RESULT" ||
        message.requestId !== requestId
      ) {
        return;
      }

      window.clearTimeout(timeout);
      window.removeEventListener("message", onMessage);
      resolve(Boolean(message.response?.ok));
    }

    window.addEventListener("message", onMessage);
    window.postMessage(
      {
        source: "constella-web",
        type: "CONSTELLA_OPEN_CONNECTOR_SETTINGS",
        requestId,
      },
      window.location.origin
    );
  });
}

function short(value: string) {
  if (value.length < 18) return value;
  return `${value.slice(0, 10)}...${value.slice(-6)}`;
}

function makeEvent(agent: AgentEvent["agent"], action: string, detail: string, status: AgentEvent["status"] = "executed"): AgentEvent {
  return {
    id: `EVT-${Math.floor(Math.random() * 9000 + 1000)}`,
    agent,
    action,
    status,
    detail,
    time: new Date().toLocaleTimeString("tr-TR", { hour: "2-digit", minute: "2-digit" }),
  };
}

function readLocalProfiles(): LocalProfile[] {
  try {
    return JSON.parse(window.localStorage.getItem("constella-profiles") ?? "[]") as LocalProfile[];
  } catch {
    return [];
  }
}

function writeLocalProfiles(profiles: LocalProfile[]) {
  window.localStorage.setItem("constella-profiles", JSON.stringify(profiles));
}

function makeReferralCode(wallet: string) {
  const clean = wallet.replace(/[^a-z0-9]/gi, "").toUpperCase();
  return `CST-${clean.slice(0, 4) || "USER"}-${Math.random().toString(36).slice(2, 7).toUpperCase()}`;
}

function normalizeInvite(code: string) {
  return code.trim().toUpperCase();
}

function agentNameForAction(actionType: AgentActionType): AgentEvent["agent"] {
  if (actionType === "payout_batch") return "Payout Agent";
  if (actionType === "access_grant") return "Payment Agent";
  return "Privacy Agent";
}

function agentIdForAction(actionType: AgentActionType) {
  if (actionType === "payout_batch") return "payout-agent";
  if (actionType === "access_grant") return "payment-agent";
  return "privacy-agent";
}

export default function App() {
  const { language, theme, toggleLanguage, toggleTheme } = useUiPreferences();
  const [stage, setStage] = useState<ProductStage>("landing");
  const [role, setRole] = useState<WorkspaceRole>("owner");
  const [authMode, setAuthMode] = useState<AuthMode>("register");
  const [authRole, setAuthRole] = useState<WorkspaceRole>("owner");
  const [activeView, setActiveView] = useState<ViewKey>("overview");
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [analysis, setAnalysis] = useState<AnalysisResult | null>(null);
  const [capsules, setCapsules] = useState<Capsule[]>([]);
  const [selectedCapsuleId, setSelectedCapsuleId] = useState("");
  const [agentEvents, setAgentEvents] = useState<AgentEvent[]>([]);
  const [agentPolicy, setAgentPolicy] = useState<AgentPolicy | null>(null);
  const [lastAgentResult, setLastAgentResult] = useState<AgentActionResponse | null>(null);
  const [payoutPrepared, setPayoutPrepared] = useState(false);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [apiMode, setApiMode] = useState<"checking" | "online" | "fallback">("checking");
  const [dossierCache, setDossierCache] = useState<Record<string, DossierData>>({});
  const [report,setReport] = useState<Insight|null>(null);
  const [paymentIntents, setPaymentIntents] = useState<Record<string, PaymentIntent>>({});
  const [payoutSummary, setPayoutSummary] = useState<PayoutSummary | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [authError, setAuthError] = useState<string | null>(null);
  const [currentProfile, setCurrentProfile] = useState<LocalProfile | null>(null);
  const [registry, setRegistry] = useState<AnchorRegistryDeployment | null>(null);
  const [privacyCapabilities, setPrivacyCapabilities] = useState<PrivacyCapabilities | null>(null);
  const [privacyProof, setPrivacyProof] = useState<PrivacyVerification | null>(null);
  const walletState = useSolanaWallet();
  const walletBalance = useWalletBalance(walletState.identity);
  const wallet = walletState.identity?.address ?? null;
  const walletNetworkReady = walletState.identity?.network.toUpperCase() === SOLANA_DEVNET.network;
  const walletReady = Boolean(wallet && walletState.identity?.source === "wallet" && walletNetworkReady);

  const selectedCapsule = useMemo(
    () => capsules.find((capsule) => capsule.id === selectedCapsuleId) ?? capsules[0] ?? null,
    [capsules, selectedCapsuleId]
  );

  useEffect(() => {
    let active = true;
    setReport(null);
    if (wallet && selectedCapsule && activeView === "vault") {
      fetchLicensedReport(selectedCapsule.id,wallet).then(value=>{if(active) setReport(value);}).catch(()=>{});
    }
    return () => {active=false;};
  },[wallet,selectedCapsule?.id,selectedCapsule?.paymentVerifiedAt,activeView]);

  const stats = useMemo(() => {
    const listed = capsules.filter((capsule) => capsule.status === "listed" || capsule.status === "paid").length;
    const avgPrivacy = capsules.length
      ? Math.round(capsules.reduce((sum, capsule) => sum + capsule.privacyScore, 0) / capsules.length)
      : 0;
    const payoutPool = capsules.reduce((sum, capsule) => sum + capsule.payoutPool, 0);
    const paid = capsules.filter((capsule) => capsule.buyerAccess).length;
    return { listed, avgPrivacy, payoutPool, paid };
  }, [capsules]);

  useEffect(() => {
    let active = true;

    async function hydrateFromApi() {
      setBusyAction("hydrate");
      try {
        const health = await fetchApiHealth();
        if (!active) return;
        setApiMode(health?.ok ? "online" : "fallback");
        if (!health?.ok) return;
        const loadedCapsules = await fetchCapsules();
        if (!active) return;
        setCapsules(loadedCapsules);
        const registryDeployment = await fetchAnchorRegistry();
        if (!active) return;
        setRegistry(registryDeployment);
        const privacy = await fetchPrivacyCapabilities();
        if (!active) return;
        setPrivacyCapabilities(privacy);
        const policy = await fetchAgentPolicies();
        if (!active) return;
        setAgentPolicy(policy);
        const auditLog = await fetchAgentAuditLog();
        if (!active) return;
        setAgentEvents(auditLog);
        if (loadedCapsules.length && !loadedCapsules.some((capsule) => capsule.id === selectedCapsuleId)) {
          setSelectedCapsuleId(loadedCapsules[0].id);
        } else if (!loadedCapsules.length) {
          setSelectedCapsuleId("");
        }
      } finally {
        if (active) setBusyAction((current) => (current === "hydrate" ? null : current));
      }
    }

    hydrateFromApi();
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    const bootstrap = getExtensionImportBootstrap();
    if (!bootstrap) return;
    let active = true;
    setRole("owner");
    setStage("workspace");
    setActiveView("upload");
    setBusyAction("extension-import");
    bootstrap.request
      .then((result) => {
        if (!active) return;
        setAnalysis(result);
        setNotice(
          pick(
            language,
            "Connector sinyalleri aktarıldı. Ham geçmiş saklanmadı.",
            "Connector signals transferred. Raw history was not stored."
          )
        );
        pushEvent(
          makeEvent(
            "Privacy Agent",
            "Chrome extension privacy review executed",
            `${result.rowCount} normalized shopping-interest events profiled without storing raw rows or browser history.`
          )
        );
      })
      .catch((error) => {
        if (!active) return;
        setNotice(error instanceof Error ? error.message : "Browser connector import failed.");
      })
      .finally(() => {
        if (active) setBusyAction((current) => (current === "extension-import" ? null : current));
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (activeView !== "marketplace" || apiMode !== "online") return;
    let active = true;
    fetchMarketplaceCapsules().then((marketCapsules) => {
      if (!active) return;
      setCapsules(marketCapsules);
      if (marketCapsules.length && !marketCapsules.some((capsule) => capsule.id === selectedCapsuleId)) {
        setSelectedCapsuleId(marketCapsules[0].id);
      } else if (!marketCapsules.length) {
        setSelectedCapsuleId("");
      }
    });
    return () => {
      active = false;
    };
  }, [activeView, apiMode]);

  useEffect(() => {
    if (activeView !== "dossier" || !selectedCapsule) return;
    let active = true;
    setBusyAction("dossier");
    fetchDossier(selectedCapsule).then((dossier) => {
      if (!active) return;
      if (dossier) setDossierCache((current) => ({ ...current, [dossier.capsuleId]: dossier }));
      setBusyAction((current) => (current === "dossier" ? null : current));
    });
    return () => {
      active = false;
    };
  }, [activeView, selectedCapsule]);

  useEffect(() => {
    if (activeView !== "payouts") return;
    let active = true;
    setBusyAction("payout-summary");
    fetchPayoutSummary().then((summary) => {
      if (!active) return;
      setPayoutSummary(summary);
      setBusyAction((current) => (current === "payout-summary" ? null : current));
    });
    return () => {
      active = false;
    };
  }, [activeView, capsules]);

  useEffect(() => {
    if (activeView !== "proofs" || !selectedCapsule) return;
    let active = true;
    fetchCapsulePrivacy(selectedCapsule).then((result) => {
      if (!active) return;
      setPrivacyProof(result?.verification ?? null);
    });
    return () => {
      active = false;
    };
  }, [activeView, selectedCapsule]);

  function go(view: ViewKey) {
    setActiveView(view);
    setSidebarOpen(false);
  }

  function openAuth(nextRole?: WorkspaceRole, mode: AuthMode = "register") {
    if (nextRole) setAuthRole(nextRole);
    setAuthMode(mode);
    setAuthError(null);
    setStage("auth");
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  function enterWorkspace(intent: AuthIntent) {
    const walletAddress = walletState.identity?.address;
    if (!walletAddress) {
      setAuthError(pick(language, "Devam etmek için önce cüzdan bağlayın.", "Connect a wallet before continuing."));
      return;
    }

    const profiles = readLocalProfiles();
    const existingForWallet = profiles.find((profile) => profile.wallet === walletAddress);
    if (existingForWallet && existingForWallet.role !== intent.role) {
      setAuthError(
        pick(
          language,
          "Bu cüzdan farklı bir rolle kayıtlı. Aynı cüzdan iki rol için kullanılamaz.",
          "This wallet is already registered with another role. One wallet cannot use both roles."
        )
      );
      return;
    }

    let profile = profiles.find((item) => item.wallet === walletAddress && item.role === intent.role) ?? null;
    if (intent.mode === "login") {
      if (!profile) {
        setAuthError(pick(language, "Bu cüzdanla kayıt bulunamadı. Önce davet koduyla kayıt olun.", "No account was found for this wallet. Register with an invite code first."));
        return;
      }
    } else {
      if (profile) {
        setAuthError(pick(language, "Bu cüzdan zaten kayıtlı. Giriş sekmesini kullanın.", "This wallet is already registered. Use the login tab."));
        return;
      }
      const invite = normalizeInvite(intent.inviteCode);
      const usedInvites = new Set(profiles.map((item) => normalizeInvite(item.inviteCode)));
      const firstInviteAllowed = profiles.length === 0 && invite === "CONSTELLA-FOUNDERS";
      const referralAllowed = profiles.some((item) => normalizeInvite(item.referralCode) === invite) && !usedInvites.has(invite);
      if (!firstInviteAllowed && !referralAllowed) {
        setAuthError(pick(language, "Davet kodu geçersiz veya daha önce kullanılmış.", "The invite code is invalid or has already been used."));
        return;
      }
      profile = {
        inviteCode: invite,
        joinedAt: new Date().toISOString(),
        referralCode: makeReferralCode(walletAddress),
        role: intent.role,
        wallet: walletAddress,
      };
      writeLocalProfiles([...profiles, profile]);
    }

    setCurrentProfile(profile);
    setAuthError(null);
    setRole(intent.role);
    setStage("workspace");
    setActiveView("overview");
    setSidebarOpen(false);
    window.scrollTo({ top: 0 });
  }

  function pushEvent(event: AgentEvent) {
    setAgentEvents((current) => [event, ...current].slice(0, 8));
  }

  function applyAgentResult(result: AgentActionResponse | null) {
    if (!result) return;
    setLastAgentResult(result);
    if (result.event) pushEvent(result.event);
    if (result.capsule) {
      setCapsules((current) => current.map((item) => (item.id === result.capsule?.id ? { ...item, ...result.capsule } : item)));
    }
    if (result.payoutSummary) {
      setPayoutSummary(result.payoutSummary);
      setPayoutPrepared(true);
    }
    setNotice(
      result.kind === "blocked" || result.decision.status === "blocked"
        ? result.event.detail
        : `${result.event.action}: ${result.decision.stateChanges.join(", ") || "audit"}`
    );
  }

  async function runSelectedAgentAction(actionType: AgentActionType) {
    if (!selectedCapsule && actionType !== "payout_batch") {
      setNotice(pick(language, "Bu otomasyon için önce kapsül oluşturun.", "Create a capsule before running this agent action."));
      return;
    }
    setBusyAction(`agent:${actionType}`);
    try {
      const result = await runAgentAction({
        actionType,
        agent: agentNameForAction(actionType),
        agentId: agentIdForAction(actionType),
        apply: actionType === "price_recommendation",
        capsuleId: selectedCapsule?.id,
      });
      applyAgentResult(result);
    } finally {
      setBusyAction(null);
    }
  }

  async function connectWallet() {
    setBusyAction("wallet-connect");
    setNotice(null);
    try {
      const identity = await walletState.connect();
      if (!identity) return;
      pushEvent(
        makeEvent(
          "Payment Agent",
          "Phantom identity connected",
          `${short(identity.address)} is active on ${identity.network}. Public key now represents the wallet identity.`
        )
      );
    } catch (error) {
      setAuthError(error instanceof Error ? error.message : "Wallet unavailable");
      setNotice(error instanceof Error ? error.message : "Wallet unavailable");
    } finally {
      setBusyAction(null);
    }
  }

  function activateDemoWallet() {
    const intendedRole = stage === "auth" ? authRole : role;
    const identity = walletState.useDemoIdentity(intendedRole === "buyer" ? demoBuyerWallet : undefined);
    setNotice(
      pick(
        language,
        "DEMO kimliği aktif. Hackathon devnet akışında kapsül oluşturma ve ödeme için Phantom DEVNET gerekir.",
        "DEMO identity is active. Hackathon devnet mode requires Phantom DEVNET for capsule creation and payment."
      )
    );
    pushEvent(makeEvent("Payment Agent", "DEMO identity enabled", `${short(identity.address)} is active for UI walkthroughs only; no chain signature is implied.`));
  }

  function clearWallet() {
    walletState.disconnect();
    setNotice(pick(language, "Yerel cüzdan kimliği temizlendi.", "Local wallet identity cleared."));
  }

  async function openConnectorExtension() {
    setNotice(null);
    const opened = await requestConnectorSettingsPanel();
    if (opened) {
      setNotice(
        pick(
          language,
          "Connector ayar paneli Chrome uzantısında açıldı. İzin, site listesi ve aktarım oradan yönetilir.",
          "Connector settings opened in the Chrome extension. Consent, allowed sites, and transfer are managed there."
        )
      );
      pushEvent(makeEvent("Privacy Agent", "Connector settings opened", "The contributor opened the Chrome extension control panel for consent and local transfer settings."));
      return;
    }

    setNotice(
      pick(
        language,
        "Uzantı köprüsü yanıt vermedi; ayar panelini doğrudan açmayı deniyorum. Açılmazsa chrome://extensions sayfasında Constella uzantısını güncelleyin ve bu sayfayı yenileyin.",
        "The extension bridge did not respond; trying to open the settings page directly. If it does not open, reload the Constella extension from chrome://extensions and refresh this page."
      )
    );
    setNotice(pick(language,"Chrome uzantılarından Constella ayarlarını açın.","Open Constella settings from the Chrome extensions menu."));
  }

  async function mintCapsule() {
    if (!walletReady || !wallet) {
      setNotice(
        pick(
          language,
          "Hackathon devnet modu: kapsül oluşturmak için Phantom cüzdanını DEVNET ağında bağlayın.",
          "Hackathon devnet mode: connect a Phantom wallet on DEVNET before creating a capsule."
        )
      );
      pushEvent(makeEvent("Privacy Agent", "Capsule mint blocked", "A real Phantom DEVNET identity is required before a capsule draft can be prepared.", "blocked"));
      return;
    }
    if (!analysis) {
      setNotice(pick(language, "Kapsül oluşturmadan önce connector sinyali aktarın.", "Transfer connector signals before creating a capsule."));
      return;
    }
    if (registry?.status !== "deployed") {setNotice(pick(language,"Devnet program dağıtımı bekleniyor.","Devnet program deployment pending.")); return;}
    setBusyAction("mint");
    try {
      const nextCapsule = await createCapsuleDraft({ analysis, wallet, sequence: capsules.length + 1 });
      setCapsules((current) => [nextCapsule, ...current]);
      setSelectedCapsuleId(nextCapsule.id);
      go("capsule");
      pushEvent(makeEvent("Privacy Agent", "Capsule listing prepared", "The agent stayed inside contributor-approved price and raw-data access safeguards."));
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "Capsule creation failed.");
    } finally {
      setBusyAction(null);
    }
  }

  async function payForReport(capsuleId: string) {
    if (!walletReady || !wallet) {
      setNotice(
        pick(
          language,
          "Hackathon devnet modu: rapor açmak için Phantom cüzdanını DEVNET ağında bağlayın. DEMO cüzdanı ödeme açmaz.",
          "Hackathon devnet mode: connect a Phantom wallet on DEVNET to unlock reports. The test wallet cannot unlock payments."
        )
      );
      pushEvent(makeEvent("Payment Agent", "x402 payment blocked", "Buyer wallet identity is required before report access verification.", "blocked"));
      return;
    }
    setBusyAction(`pay:${capsuleId}`);
    const capsule = capsules.find((item) => item.id === capsuleId);
    if (!capsule) {
      setBusyAction(null);
      return;
    }
    try {
      const paymentIntent = await createX402PaymentIntent(capsule, wallet);
      if (!paymentIntent) {
        throw new Error("Payment intent could not be prepared.");
      }
      setPaymentIntents((current) => ({ ...current, [capsuleId]: paymentIntent }));
      setNotice(
        pick(
          language,
          `${paymentIntent.amount} SOL için devnet ödeme isteği hazırlandı. Phantom imzası istenecek.`,
          `${paymentIntent.amount} SOL devnet payment request prepared. Phantom signature will be requested.`
        )
      );

      const key = orderKey(capsuleId,wallet)+":"+paymentIntent.id;
      let txHash = localStorage.getItem(key);
      if (!txHash) {
        txHash = (await sendPayment(paymentIntent,wallet)).hash;
        localStorage.setItem(key,txHash);
      }
      const proof = {paymentIntentId:paymentIntent.id,txHash,settlementMode:"solana-devnet-payment" as const};

      const paymentState = await verifyX402Payment(capsule, wallet, proof);
      setCapsules((current) => current.map((item) => (item.id === capsuleId ? { ...item, ...paymentState } : item)));
      if (apiMode === "online") setCapsules(await fetchCapsules());
      setReport(await fetchLicensedReport(capsuleId,wallet));
      const grant = await runAgentAction({
        actionType: "access_grant",
        agent: "Payment Agent",
        agentId: "payment-agent",
        capsuleId,
      });
      applyAgentResult(grant);
      setSelectedCapsuleId(capsuleId);
      go("vault");
      pushEvent(
        makeEvent(
          "Payment Agent",
          "native SOL x402 payment verified",
          "Phantom signed a native SOL payment, Solana RPC accepted the transaction, and the report endpoint unlocked."
        )
      );
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "x402 payment flow failed.");
      pushEvent(makeEvent("Payment Agent", "x402 payment failed", error instanceof Error ? error.message : "Payment flow failed.", "blocked"));
    } finally {
      setBusyAction(null);
    }
  }


  async function preparePayout() {
    setBusyAction("payout");
    try {
      const result = await runAgentAction({
        actionType: "payout_batch",
        agent: "Payout Agent",
        agentId: "payout-agent",
        capsuleId: selectedCapsule?.id,
      });
      if (result) {
        applyAgentResult(result);
      } else {
        await preparePayoutBatch();
        const summary = await fetchPayoutSummary();
        setPayoutSummary(summary);
        setPayoutPrepared(true);
      }
      go("payouts");
    } finally {
      setBusyAction(null);
    }
  }

  const offline = apiMode === "fallback" && <aside className="apiOffline" role="status">{pick(language, "API çevrimdışı · Yerelde çalıştırın", "API offline: run locally")}</aside>;
  if (stage === "landing") {
    return <>{offline}<LandingPage language={language} onAuth={openAuth} theme={theme} toggleLanguage={toggleLanguage} toggleTheme={toggleTheme} /></>;
  }

  if (stage === "auth") {
    return (
      <>{offline}<AuthPage
        authError={authError}
        authMode={authMode}
        authRole={authRole}
        busyAction={busyAction}
        language={language}
        onConnect={() => void connectWallet()}
        onDemo={activateDemoWallet}
        onDisconnect={clearWallet}
        onBack={() => setStage("landing")}
        onMode={setAuthMode}
        onRole={setAuthRole}
        onSubmit={enterWorkspace}
        theme={theme}
        toggleLanguage={toggleLanguage}
        toggleTheme={toggleTheme}
        walletAddress={walletState.identity?.address ?? null}
        walletSource={walletState.identity?.source ?? null}
      /></>
    );
  }

  const navItems = role === "owner" ? ownerNav : buyerNav;
  const activeLabel = navItems.find((item) => item.key === activeView) ?? contextualNav[activeView] ?? navItems[0];
  const buyerMarketCapsules = role === "buyer" && wallet ? capsules.filter((capsule) => capsule.owner !== wallet) : capsules;
  const screens: Record<ViewKey, React.ReactNode> = {
    overview: (
      <WorkspaceOverview
        balance={walletBalance}
        busyAction={busyAction}
        language={language}
        onConnect={() => void connectWallet()}
        onDemo={activateDemoWallet}
        onDisconnect={clearWallet}
        onOpenConnector={() => void openConnectorExtension()}
        onNavigate={go}
        onMarketplace={() => go("marketplace")}
        registry={registry}
        role={role}
        stats={stats}
        walletState={walletState}
      />
    ),
    owner: <OwnerDashboard capsules={capsules} language={language} onOpenConnector={() => void openConnectorExtension()} onSelect={(id) => { setSelectedCapsuleId(id); go("capsule"); }} stats={stats} wallet={wallet} />,
    upload: <UploadReview analysis={analysis} busyAction={busyAction} language={language} onMint={mintCapsule} onOpenConnector={() => void openConnectorExtension()} wallet={wallet} walletReady={walletReady} />,
    capsule: selectedCapsule ? <CapsuleDetail agentPolicy={agentPolicy} busyAction={busyAction} capsule={selectedCapsule} language={language} lastAgentResult={lastAgentResult} onAgentAction={(actionType) => void runSelectedAgentAction(actionType)} registry={registry} /> : <NoCapsuleState language={language} onUpload={() => void openConnectorExtension()} />,
    marketplace: <Marketplace busyAction={busyAction} capsules={buyerMarketCapsules} language={language} onOpenVault={(id) => { setSelectedCapsuleId(id); go("vault"); }} walletReady={walletReady} />,
    vault: selectedCapsule ? <InsightVault report={report?.accessBuyer === wallet && report?.capsuleId === selectedCapsule.id ? report : null} busyAction={busyAction} capsule={selectedCapsule} language={language} onPay={() => payForReport(selectedCapsule.id)} paymentIntent={paymentIntents[selectedCapsule.id]} walletReady={walletReady} walletSource={walletState.identity?.source ?? null} /> : <NoCapsuleState language={language} onUpload={() => go("marketplace")} marketplace />,
    proofs: selectedCapsule ? <ProofCenter agentEvents={agentEvents} capsule={selectedCapsule} capabilities={privacyCapabilities} language={language} registry={registry} verification={privacyProof} /> : <NoCapsuleState language={language} onUpload={() => void openConnectorExtension()} />,
    dossier: selectedCapsule ? <Dossier busyAction={busyAction} capsule={selectedCapsule} dossier={dossierCache[selectedCapsule.id]} language={language} /> : <NoCapsuleState language={language} onUpload={() => void openConnectorExtension()} />,
    payouts: <Payouts busyAction={busyAction} capsules={capsules} language={language} onPrepare={preparePayout} prepared={payoutPrepared} summary={payoutSummary} />,
    profile: <ProfileSettings currentProfile={currentProfile} language={language} role={role} wallet={wallet} walletSource={walletState.identity?.source ?? null} />,
  };

  return (
    <div className="workspaceApp">
      <button className={sidebarOpen ? "mobileScrim visible" : "mobileScrim"} onClick={() => setSidebarOpen(false)} aria-label={pick(language, "Menüyü kapat", "Close menu")} />
      <aside className={sidebarOpen ? "workspaceSidebar open" : "workspaceSidebar"}>
        <Brand compact />
        <div className="roleBadge">
          {role === "owner" ? <Database size={17} /> : <BriefcaseBusiness size={17} />}
          <span>
            <small>{pick(language, "Çalışma alanı", "Workspace")}</small>
            <strong>{role === "owner" ? pick(language, "Katkıcı", "Contributor") : pick(language, "Alıcı", "Buyer")}</strong>
          </span>
        </div>
        <nav className="workspaceNav" aria-label={pick(language, "Ana menu", "Main menu")}>
          {navItems.map((item) => {
            const ItemIcon = item.icon;
            return (
              <button className={item.key === activeView ? "workspaceNavItem active" : "workspaceNavItem"} key={item.key} onClick={() => go(item.key)} title={pick(language, item.trLabel, item.enLabel)}>
                <ItemIcon size={18} strokeWidth={2.1} />
                <span>{pick(language, item.trLabel, item.enLabel)}</span>
                <small>{item.eyebrow}</small>
              </button>
            );
          })}
        </nav>
        <div className="sidebarFooter">
          <div className="protocolMini">
            <BadgeCheck size={17} />
            <span>
              <strong>{pick(language, "Zincir kaydı", "Chain record")}</strong>
              <small>{registry?.status === "deployed" ? pick(language, "hazır", "ready") : pick(language, "yükleniyor", "loading")}</small>
            </span>
          </div>
          <button className="sidebarLink" onClick={() => setStage("landing")} title={pick(language, "Ana sayfaya dönün", "Return home")}>
            <Home size={17} />
            <span>{pick(language, "Ana sayfaya dönün", "Return home")}</span>
          </button>
        </div>
      </aside>

      <main className="workspaceMain">{offline}
        <header className="workspaceTopbar">
          <button className="iconButton mobileOnly" onClick={() => setSidebarOpen(true)} aria-label={pick(language, "Menüyü aç", "Open menu")}>
            <Menu size={20} />
          </button>
          <div className="pageIdentity">
            <p className="eyebrow">{activeLabel.eyebrow}</p>
            <h1>{pick(language, activeLabel.trLabel, activeLabel.enLabel)}</h1>
          </div>
          <div className="topActions">
            <PreferenceControls language={language} theme={theme} toggleLanguage={toggleLanguage} toggleTheme={toggleTheme} />
            <button className={wallet ? "walletButton connected" : "walletButton"} onClick={() => (wallet ? void walletState.refresh() : void connectWallet())} disabled={busyAction === "wallet-connect" || walletState.status === "checking"}>
              <WalletCards size={17} />
              <span>{wallet ? short(wallet) : pick(language, "Cüzdan bağlayın", "Connect wallet")}</span>
            </button>
          </div>
        </header>
        {notice && (
          <div className="notice" role="status">
            <span>{notice}</span>
            <button onClick={() => setNotice(null)}>{pick(language, "Kapat", "Dismiss")}</button>
          </div>
        )}
        {screens[activeView]}
      </main>
    </div>
  );
}

function LandingPage({
  language,
  onAuth,
  theme,
  toggleLanguage,
  toggleTheme,
}: {
  language: Language;
  onAuth: (role?: WorkspaceRole, mode?: AuthMode) => void;
  theme: "light" | "dark";
  toggleLanguage: () => void;
  toggleTheme: () => void;
}) {
  return (
    <div className="publicPage">
      <header className="publicHeader">
        <Brand />
        <nav className="publicNav" aria-label={pick(language, "Tanitim menusu", "Marketing navigation")}>
          <a href="#product">{pick(language, "Teklif", "Offer")}</a>
          <a href="#roles">{pick(language, "Kullanım Alanları", "Use cases")}</a>
          <a href="#how">{pick(language, "Nasıl Çalışır", "How it works")}</a>
          <a href="#proof">{pick(language, "Altyapı", "Infrastructure")}</a>
        </nav>
        <div className="publicActions">
          <PreferenceControls language={language} theme={theme} toggleLanguage={toggleLanguage} toggleTheme={toggleTheme} />
          <button className="ghostButton" onClick={() => onAuth(undefined, "login")}>{pick(language, "Giriş yapın", "Log in")}</button>
          <button className="primary compact" onClick={() => onAuth(undefined, "register")}>{pick(language, "Başlayın", "Get started")}<ArrowRight size={16} /></button>
        </div>
      </header>

      <main>
        <section className="landingHero">
          <div className="heroBackdrop" />
          <div className="landingContainer heroLayout">
            <div className="landingHeroCopy">
              <div className="heroPill"><ShieldCheck size={15} />{pick(language, "İzinli içgörü protokolü", "Consented insight protocol")}</div>
              <h1>{pick(language, "Kişisel veri değil, lisanslı içgörü.", "Licensed insights, not personal data.")}</h1>
              <p>
                {pick(
                  language,
                  "Constella, izinli alışveriş sinyallerini privacy-safe capsule'a çevirir. Alıcı ham veri değil, skorlanmış rapor alır. Lisans, ödeme ve payout Solana üzerinde izlenir.",
                  "Constella turns consented shopping signals into privacy-safe capsules. Buyers receive scored reports, not raw data. Licensing, payment, and payouts are tracked on Solana."
                )}
              </p>
              <div className="landingCtas">
                <button className="primary heroButton" onClick={() => onAuth("owner", "register")}>{pick(language, "Katkıcı girişi", "Contributor access")}<ArrowRight size={17} /></button>
                <button className="secondary heroButton" onClick={() => onAuth("buyer", "register")}>{pick(language, "Alıcı girişi", "Buyer access")}<BriefcaseBusiness size={17} /></button>
              </div>
              <div className="heroTrust">
                <span><Check size={15} />{pick(language, "İzinli connector", "Consent connector")}</span>
                <span><Check size={15} />{pick(language, "Ham veri kapalı", "Raw data sealed")}</span>
                <span><Check size={15} />{pick(language, "Solana payout", "Solana payouts")}</span>
              </div>
            </div>
            <ProtocolPreview language={language} />
          </div>
        </section>

        <section className="proofRibbon">
          <div className="landingContainer ribbonGrid">
            <span><WalletCards size={19} />{pick(language, "Cüzdan kimliği", "Wallet identity")}</span>
            <span><Globe2 size={19} />{pick(language, "Consent connector", "Consent connector")}</span>
            <span><ShieldCheck size={19} />{pick(language, "Privacy capsule", "Privacy capsule")}</span>
            <span><CircleDollarSign size={19} />{pick(language, "Ödeme kapısı", "Payment gate")}</span>
          </div>
        </section>

        <section className="landingSection" id="product">
          <div className="landingContainer">
            <div className="sectionIntro">
              <p className="eyebrow">{pick(language, "Teklif", "Offer")}</p>
              <h2>{pick(language, "Sinyaller içgörü kapsülüne dönüşür.", "Signals become insight capsules.")}</h2>
              <p>{pick(language, "İzin, kalite, lisans ve payout tek akışta takip edilir.", "Consent, quality, licensing, and payouts stay in one flow.")}</p>
            </div>
            <div className="featureGrid">
              <FeatureCard icon={Database} title={pick(language, "İçgörü kapsülü", "Insight capsule")} text={pick(language, "Kategori, aksiyon ve fiyat bandı sinyalleri özetlenir.", "Category, action, and price-band signals are summarized.")} />
              <FeatureCard icon={ShieldCheck} title={pick(language, "Gizlilik sınırı", "Privacy boundary")} text={pick(language, "Şifre, cookie, form ve ham geçmiş rapora girmez.", "Passwords, cookies, forms, and raw history stay out.")} />
              <FeatureCard icon={CircleDollarSign} title={pick(language, "Rapor erişimi", "Report access")} text={pick(language, "Ödeme doğrulanınca sadece lisanslı rapor açılır.", "Payment unlocks only the licensed report.")} />
              <FeatureCard icon={BadgeCheck} title={pick(language, "Solana kaydı", "Solana record")} text={pick(language, "Commitment, lisans ve payout kayıtları izlenebilir.", "Commitments, licenses, and payouts are traceable.")} />
              <FeatureCard icon={Sparkles} title={pick(language, "Sınırlı ajanlar", "Bounded agents")} text={pick(language, "Ajanlar yalnızca izinli politika aksiyonları alır.", "Agents run only approved policy actions.")} />
              <FeatureCard icon={BarChart3} title={pick(language, "Kalite skoru", "Quality score")} text={pick(language, "Model sinyalin kalitesini ve riskini puanlar.", "The model scores signal quality and risk.")} />
            </div>
          </div>
        </section>

        <section className="landingSection rolesSection" id="roles">
          <div className="landingContainer">
            <div className="sectionIntro narrow">
              <p className="eyebrow">{pick(language, "Roller", "Roles")}</p>
              <h2>{pick(language, "İki taraf, tek gizlilik sınırı.", "Two sides, one privacy boundary.")}</h2>
            </div>
            <div className="roleGrid">
              <RoleCard icon={Database} eyebrow={pick(language, "Katkıcı", "Contributor")} title={pick(language, "İzinli sinyal gönderir, payout'u izler.", "Contributes signals and tracks payouts.")} bullets={[pick(language, "Demo/partner connector", "Demo/partner connector"), pick(language, "Privacy score", "Privacy score"), pick(language, "Gelir payı", "Revenue share")]} action={pick(language, "Katkıcı kaydı", "Contributor signup")} onAction={() => onAuth("owner", "register")} />
              <RoleCard icon={BriefcaseBusiness} eyebrow={pick(language, "Alıcı", "Buyer")} title={pick(language, "Cohort raporu lisanslar.", "Licenses cohort reports.")} bullets={[pick(language, "İçgörü pazarı", "Insight market"), pick(language, "402 ödeme kapısı", "402 payment gate"), pick(language, "Lisans belgesi", "License dossier")]} action={pick(language, "Alıcı kaydı", "Buyer signup")} onAction={() => onAuth("buyer", "register")} />
            </div>
          </div>
        </section>

        <section className="landingSection" id="how">
          <div className="landingContainer">
            <div className="sectionIntro narrow">
              <p className="eyebrow">{pick(language, "Akış", "Flow")}</p>
              <h2>{pick(language, "Demo akışı dört adım.", "The demo runs in four steps.")}</h2>
            </div>
            <div className="stepGrid">
              <StepCard number="01" title={pick(language, "Cüzdan", "Wallet")} text={pick(language, "Kullanıcı cüzdan ve davet kodu ile kayıt olur.", "Users register with a wallet and invite code.")} />
              <StepCard number="02" title={pick(language, "Connector", "Connector")} text={pick(language, "İzinli alışveriş sinyali aktarılır.", "Consented shopping signals are transferred.")} />
              <StepCard number="03" title={pick(language, "Kapsül", "Capsule")} text={pick(language, "Sinyal skorlanır ve lisanslanır.", "The signal is scored and licensed.")} />
              <StepCard number="04" title={pick(language, "Rapor", "Report")} text={pick(language, "Ödeme sonrası ham veri değil rapor açılır.", "Payment unlocks a report, not raw data.")} />
            </div>
          </div>
        </section>

        <section className="networkSection" id="proof">
          <div className="landingContainer networkStackLayout">
            <div className="networkIntro">
              <p className="eyebrow">Solana</p>
              <h2>{pick(language, "Solana yalnızca rozet değil.", "Solana is not a badge.")}</h2>
              <p>{pick(language, "Cüzdan, commitment, ödeme, lisans ve payout ayrı teknik katmanlardır.", "Wallets, commitments, payments, licenses, and payouts are separate technical layers.")}</p>
            </div>
            <div className="techLayerGrid">
              <TechLayer number="01" title="Phantom" text={pick(language, "Cüzdan hesabı ve imza yüzeyi.", "Wallet account and signing surface.")} />
              <TechLayer number="02" title={pick(language, "Davet kodu", "Invite code")} text={pick(language, "Cüzdan tek rolle kayıt olur.", "One wallet registers with one role.")} />
              <TechLayer number="03" title={pick(language, "Connector analiz", "Connector analysis")} text={pick(language, "Sinyal kalite ve PII riskiyle incelenir.", "Signals are checked for quality and PII risk.")} />
              <TechLayer number="04" title={pick(language, "Privacy guard", "Privacy guard")} text={pick(language, "Ham veri rapora taşınmaz.", "Raw data never moves into the report.")} />
              <TechLayer number="05" title="Poseidon" text={pick(language, "Kapsül commitment ile bağlanır.", "The capsule is bound to a commitment.")} />
              <TechLayer number="06" title="Anchor" text={pick(language, "Lisans ve erişim durumu kaydedilir.", "License and access state are recorded.")} />
              <TechLayer number="07" title="SOL / 402" text={pick(language, "Ödeme kapısı raporu açar.", "The payment gate unlocks the report.")} />
              <TechLayer number="08" title={pick(language, "Ajanlar", "Agents")} text={pick(language, "Sadece izinli aksiyon alır.", "They run only allowed actions.")} />
              <TechLayer number="09" title={pick(language, "Random Forest", "Random Forest")} text={pick(language, "Kalite sinyali üretir.", "Produces a quality signal.")} />
              <TechLayer number="10" title={pick(language, "Payout", "Payout")} text={pick(language, "Katkıcı payı izlenir.", "Contributor share is tracked.")} />
            </div>
          </div>
        </section>
      </main>

      <footer className="publicFooter">
        <div className="landingContainer footerLayout">
          <Brand />
          <span>{pick(language, "Data. Insights. Trust.", "Data. Insights. Trust.")}</span>
        </div>
      </footer>
    </div>
  );
}

function AuthPage({
  authError,
  authMode,
  authRole,
  busyAction,
  language,
  onConnect,
  onDemo,
  onDisconnect,
  onBack,
  onMode,
  onRole,
  onSubmit,
  theme,
  toggleLanguage,
  toggleTheme,
  walletAddress,
  walletSource,
}: {
  authError: string | null;
  authMode: AuthMode;
  authRole: WorkspaceRole;
  busyAction: string | null;
  language: Language;
  onConnect: () => void;
  onDemo: () => void;
  onDisconnect: () => void;
  onBack: () => void;
  onMode: (mode: AuthMode) => void;
  onRole: (role: WorkspaceRole) => void;
  onSubmit: (intent: AuthIntent) => void;
  theme: "light" | "dark";
  toggleLanguage: () => void;
  toggleTheme: () => void;
  walletAddress: string | null;
  walletSource: "wallet" | "demo" | null;
}) {
  const [walletOptionsOpen, setWalletOptionsOpen] = useState(false);

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    onSubmit({
      inviteCode: String(form.get("inviteCode") ?? ""),
      mode: authMode,
      role: authRole,
    });
  }

  function handleWalletButton() {
    if (walletAddress) {
      setWalletOptionsOpen((current) => !current);
      return;
    }
    onConnect();
  }

  function runWalletOption(action: () => void) {
    action();
    setWalletOptionsOpen(false);
  }

  return (
    <div className="authPage">
      <header className="authHeader">
        <button className="brandButton" onClick={onBack}><Brand /></button>
        <PreferenceControls language={language} theme={theme} toggleLanguage={toggleLanguage} toggleTheme={toggleTheme} />
      </header>
      <main className="authLayout">
        <section className="authStory">
          <p className="eyebrow">{pick(language, "Cüzdan ile giriş", "Wallet access")}</p>
          <h1>{pick(language, "Hesabınız cüzdanınızla açılır.", "Your wallet is your account.")}</h1>
          <p>{pick(language, "Kayıt için tek kullanımlık davet kodu gerekir. Bir cüzdan yalnızca tek rolle kullanılabilir.", "Registration requires a one-time invite code. One wallet can use only one role.")}</p>
          <div className="authProofList">
            <span><WalletCards size={18} />{pick(language, "Phantom cüzdanınızı bağlayın", "Connect Phantom wallet")}</span>
            <span><LockKeyhole size={18} />{pick(language, "Davet kodunu girin", "Enter an invite code")}</span>
            <span><UserRound size={18} />{pick(language, "Rolünüzü seçin", "Choose your role")}</span>
          </div>
        </section>
        <section className="authCard">
          <div className="authTabs">
            <button className={authMode === "login" ? "active" : ""} onClick={() => onMode("login")}>{pick(language, "Giriş yapın", "Log in")}</button>
            <button className={authMode === "register" ? "active" : ""} onClick={() => onMode("register")}>{pick(language, "Kaydol", "Create account")}</button>
          </div>
          <div className="authCardTitle">
            <p className="eyebrow">{authMode === "login" ? pick(language, "Kayıtlı cüzdan", "Registered wallet") : pick(language, "Davetli kayıt", "Invite registration")}</p>
            <h2>{pick(language, "Rolünüzü seçin", "Choose your role")}</h2>
          </div>
          <div className="authRoleGrid">
            <button className={authRole === "owner" ? "authRole active" : "authRole"} onClick={() => onRole("owner")} type="button">
              <Database size={20} />
              <strong>{pick(language, "Katkıcı", "Contributor")}</strong>
              <span>{pick(language, "İzinli sinyal gönderir ve payout'u izler.", "Contributes signals and tracks payouts.")}</span>
            </button>
            <button className={authRole === "buyer" ? "authRole active" : "authRole"} onClick={() => onRole("buyer")} type="button">
              <BriefcaseBusiness size={20} />
              <strong>{pick(language, "Alıcı", "Buyer")}</strong>
              <span>{pick(language, "İçgörü raporu lisanslar.", "Licenses insight reports.")}</span>
            </button>
          </div>
          <div className={walletAddress ? "walletLogin connected" : "walletLogin"}>
            <div>
              <span>{pick(language, "Cüzdan", "Wallet")}</span>
              <strong>{walletAddress ? short(walletAddress) : pick(language, "Bağlı değil", "Not connected")}</strong>
              {walletSource && <small>{walletSource === "wallet" ? "Phantom" : pick(language, "DEMO cüzdanı", "DEMO wallet")}</small>}
            </div>
            <button className="secondary" onClick={handleWalletButton} disabled={busyAction === "wallet-connect"} type="button">
              <WalletCards size={16} />
              {walletAddress ? pick(language, "Değiştir", "Change") : pick(language, "Cüzdan bağla", "Connect")}
            </button>
          </div>
          {walletOptionsOpen && (
            <div className="walletOptionsPanel" role="dialog" aria-label={pick(language, "Cüzdan değiştirme seçenekleri", "Wallet change options")}>
              <button className="secondary" onClick={() => runWalletOption(onConnect)} type="button"><WalletCards size={16} />Phantom</button>
              <button className="secondary" onClick={() => runWalletOption(onDemo)} type="button"><UserRound size={16} />{pick(language, "DEMO cüzdanı", "DEMO wallet")}</button>
              <button className="textButton" onClick={() => runWalletOption(onDisconnect)} type="button">{pick(language, "Cüzdanı kaldır", "Clear wallet")}</button>
            </div>
          )}
          <form className="authForm" onSubmit={handleSubmit}>
            {authMode === "register" && (
              <label>
                <span>{pick(language, "Davet kodu", "Invite code")}</span>
                <input name="inviteCode" required placeholder="CONSTELLA-FOUNDERS" />
              </label>
            )}
            {authError && <p className="authError">{authError}</p>}
            <button className="primary authSubmit" type="submit">
              {authMode === "login" ? pick(language, "Panele girin", "Enter dashboard") : pick(language, "Kayıt ol", "Create account")}
              <ArrowRight size={17} />
            </button>
            {!walletAddress && <button className="textButton authDevWallet" onClick={onDemo} type="button">{pick(language, "DEMO cüzdanı kullan", "Use DEMO wallet")}</button>}
          </form>
          <p className="authFootnote">{pick(language, "İlk yerel kayıt için geçici kurucu kodu: CONSTELLA-FOUNDERS. Sonraki kullanıcılar profilinizdeki tek kullanımlık kodla kaydolur.", "For the first local registration use: CONSTELLA-FOUNDERS. New users register with one-time codes from your profile.")}</p>
        </section>
      </main>
    </div>
  );
}

function WorkspaceOverview({
  balance,
  busyAction,
  language,
  onConnect,
  onDemo,
  onDisconnect,
  onOpenConnector,
  onNavigate,
  onMarketplace,
  registry,
  role,
  stats,
  walletState,
}: {
  balance: WalletBalanceState;
  busyAction: string | null;
  language: Language;
  onConnect: () => void;
  onDemo: () => void;
  onDisconnect: () => void;
  onOpenConnector: () => void;
  onNavigate: (view: ViewKey) => void;
  onMarketplace: () => void;
  registry: AnchorRegistryDeployment | null;
  role: WorkspaceRole;
  stats: { listed: number; avgPrivacy: number; payoutPool: number; paid: number };
  walletState: ReturnType<typeof useSolanaWallet>;
}) {
  const ownerCards = [
    {
      icon: Globe2,
      title: pick(language, "Sinyal aktar", "Transfer signals"),
      text: pick(language, "Uzantı panelinden izinli sinyal kuyruğunu yönetin.", "Manage the consented signal queue from the extension panel."),
      action: pick(language, "Uzantıyı aç", "Open extension"),
      onClick: onOpenConnector,
    },
    {
      icon: Database,
      title: pick(language, "Kapsüllerim", "My capsules"),
      text: pick(language, "Oluşturulan insight capsule'ları takip et.", "Track created insight capsules."),
      action: pick(language, "Kapsülleri gör", "View capsules"),
      onClick: () => onNavigate("owner"),
    },
    {
      icon: CircleDollarSign,
      title: pick(language, "Gelirler", "Payouts"),
      text: pick(language, "Katkıcı payout durumunu kontrol et.", "Check contributor payout state."),
      action: pick(language, "Gelirleri gör", "View payouts"),
      onClick: () => onNavigate("payouts"),
    },
  ];
  const buyerCards = [
    {
      icon: ShoppingBag,
      title: pick(language, "İçgörü Pazarı", "Insight Market"),
      text: pick(language, "Lisanslanabilir cohort raporlarını incele.", "Review licensable cohort reports."),
      action: pick(language, "Pazarı aç", "Open market"),
      onClick: onMarketplace,
    },
    {
      icon: LockKeyhole,
      title: pick(language, "Raporlarım", "My reports"),
      text: pick(language, "Ödemesi doğrulanan raporları gör.", "View verified reports."),
      action: pick(language, "Raporlara git", "Open reports"),
      onClick: () => onNavigate("vault"),
    },
    {
      icon: FileCheck2,
      title: pick(language, "Lisanslar", "Licenses"),
      text: pick(language, "Erişim şartlarını ve işlem kaydını kontrol et.", "Check access terms and receipts."),
      action: pick(language, "Lisansları gör", "View licenses"),
      onClick: () => onNavigate("dossier"),
    },
  ];
  const cards = role === "owner" ? ownerCards : buyerCards;

  return (
    <section className="screen overviewScreen">
      <div className="dashboardHero cleanHero">
        <div>
          <p className="eyebrow">{role === "owner" ? pick(language, "Katkıcı paneli", "Contributor dashboard") : pick(language, "Alıcı paneli", "Buyer dashboard")}</p>
          <h2>{role === "owner" ? pick(language, "İçgörü kapsüllerinizi yönetin.", "Manage your insight capsules.") : pick(language, "Lisanslanabilir raporları inceleyin.", "Review licensable reports.")}</h2>
          <p>{role === "owner" ? pick(language, "Sinyal aktarımı, gizlilik skoru ve payout durumu burada görünür.", "Signal transfer, privacy score, and payout state live here.") : pick(language, "Alıcı yalnızca lisanslı rapor, makbuz ve dossier görür.", "Buyers see licensed reports, receipts, and dossiers only.")}</p>
          <div className="actionRow">
            <button className="primary" onClick={role === "owner" ? onOpenConnector : onMarketplace}>{role === "owner" ? pick(language, "Uzantıyı aç", "Open extension") : pick(language, "İçgörü pazarına git", "Open insight market")}<ArrowRight size={16} /></button>
          </div>
        </div>
        <div className="heroMetrics">
          <Metric label={role === "owner" ? pick(language, "Kapsül", "Capsules") : pick(language, "Rapor", "Reports")} value={stats.listed.toString()} />
          <Metric label={pick(language, "Gizlilik ort.", "Privacy avg.")} value={`${stats.avgPrivacy}%`} />
          <Metric label={role === "owner" ? pick(language, "Bekleyen gelir", "Pending revenue") : pick(language, "Açık rapor", "Open reports")} value={role === "owner" ? `${stats.payoutPool.toFixed(5)} SOL` : stats.paid.toString()} />
        </div>
      </div>
      <div className="overviewQuickGrid">
        {cards.map(({ action, icon: CardIcon, onClick, text, title }) => (
          <button className="overviewActionCard" key={title} onClick={onClick}>
            <span><CardIcon size={19} /></span>
            <strong>{title}</strong>
            <small>{text}</small>
            <em>{action}<ArrowRight size={14} /></em>
          </button>
        ))}
      </div>
      <WalletIdentityCard balance={balance} busyAction={busyAction} language={language} onConnect={onConnect} onDemo={onDemo} onDisconnect={onDisconnect} walletState={walletState} />
      <WorkflowRoadmap language={language} registry={registry} role={role} />
    </section>
  );
}

function WorkflowRoadmap({ language, registry, role }: { language: Language; registry: AnchorRegistryDeployment | null; role: WorkspaceRole }) {
  const ownerSteps = [
    { icon: Globe2, label: pick(language, "Sinyal aktar", "Transfer signals"), detail: pick(language, "Connector sadece izinli metadata alır.", "The connector reads only consented metadata.") },
    { icon: ShieldCheck, label: pick(language, "Kapsül oluştur", "Create capsule"), detail: pick(language, "Alıcıya ham veri yerine rapor sunulur.", "Buyers receive a report, not raw data.") },
    { icon: CircleDollarSign, label: pick(language, "Payout izle", "Track payout"), detail: pick(language, "Gelir payı Solana katmanında izlenir.", "Revenue share is tracked on Solana.") },
  ];
  const buyerSteps = [
    { icon: ShoppingBag, label: pick(language, "Rapor seç", "Choose report"), detail: pick(language, "Kapsülleri kategori ve skorla karşılaştır.", "Compare capsules by category and score.") },
    { icon: LockKeyhole, label: pick(language, "SOL ile lisansla", "License with SOL"), detail: pick(language, "Ödeme doğrulanınca rapor açılır.", "The report opens after payment verification.") },
    { icon: FileCheck2, label: pick(language, "Lisansı sakla", "Keep the license"), detail: pick(language, "Erişim şartları ve işlem kaydı ayrı tutulur.", "Terms and receipts are kept separately.") },
  ];
  const steps = role === "owner" ? ownerSteps : buyerSteps;
  return (
    <section className="workflowRoadmap">
      <div className="workflowHeading">
        <div>
          <p className="eyebrow">{pick(language, "İşlem sırası", "Workflow")}</p>
          <h3>{role === "owner" ? pick(language, "Katkıcı akışı", "Contributor flow") : pick(language, "Alıcı akışı", "Buyer flow")}</h3>
        </div>
        <span><i className={registry?.status === "deployed" ? "statusDot online" : "statusDot"} />{registry?.status === "deployed" ? pick(language, "Kayıt hazır", "Registry ready") : pick(language, "Kayıt yükleniyor", "Deployment pending")}</span>
      </div>
      <div className="workflowSteps">
        {steps.map(({ detail, icon: StepIcon, label }, index) => (
          <div className="workflowStep" key={label}>
            <small>0{index + 1}</small>
            <StepIcon size={18} />
            <strong>{label}</strong>
            <p>{detail}</p>
          </div>
        ))}
      </div>
    </section>
  );
}

function AgentCommandCenter({
  agentPolicy,
  busyAction,
  capsule,
  language,
  lastResult,
  onRun,
  role,
}: {
  agentPolicy: AgentPolicy | null;
  busyAction: string | null;
  capsule: Capsule | null;
  language: Language;
  lastResult: AgentActionResponse | null;
  onRun: (actionType: AgentActionType) => void;
  role: WorkspaceRole;
}) {
  const running = busyAction?.startsWith("agent:");
  const actions: { actionType: AgentActionType; description: string; icon: Icon; title: string }[] = [
    {
      actionType: "privacy_review",
      description: pick(language, "Tanımlayıcı alanları, açıklama kapsamını ve risk sınırlarını yeniden denetler.", "Rechecks identifiers, disclosure scope, and risk boundaries."),
      icon: ShieldCheck,
      title: pick(language, "Gizlilik incelemesi", "Privacy review"),
    },
    {
      actionType: "price_recommendation",
      description: pick(language, "Kalite, gizlilik ve katkıcı ölçeğine göre SOL fiyat aralığı önerir.", "Suggests SOL pricing from quality, privacy, and contributor scale."),
      icon: BarChart3,
      title: pick(language, "Fiyat önerisi", "Price recommendation"),
    },
    {
      actionType: "listing_prepare",
      description: pick(language, "Kapsülü yalnızca politika eşikleri sağlandığında listeler.", "Lists the capsule only when policy thresholds pass."),
      icon: FileCheck2,
      title: pick(language, "Listeleme hazırlığı", "Prepare listing"),
    },
    {
      actionType: "access_grant",
      description: pick(language, "Rapor erişimini yalnızca ödeme doğrulandıktan sonra etkinleştirir.", "Confirms report access only after verified payment."),
      icon: LockKeyhole,
      title: pick(language, "Erişim onayı", "Access grant"),
    },
    {
      actionType: "payout_batch",
      description: pick(language, "Katılımcı havuzu için denetlenebilir ödeme grubu hazırlar.", "Prepares an auditable payout batch for contributors."),
      icon: CircleDollarSign,
      title: pick(language, "Ödeme grubu", "Payout batch"),
    },
  ];

  return (
    <section className="agentCommandCard">
      <div className="agentCommandHeader">
        <div>
          <p className="eyebrow">{pick(language, "Otomasyon Merkezi", "Automation Center")}</p>
          <h3>{pick(language, "Politika kontrollü işlemler", "Policy-controlled operations")}</h3>
          <p>{pick(language, "Her aksiyon politika kontrolünden geçer ve denetim kaydına yazılır.", "Every action passes policy checks and enters the audit trail.")}</p>
        </div>
        <span className="agentMode">{agentPolicy?.autonomyModel ?? "loading policy"}</span>
      </div>
      <div className="agentPolicyStrip">
        <span>{pick(language, "Seçili kapsül", "Selected capsule")}: <strong>{capsule?.id ?? pick(language, "henüz yok", "not created yet")}</strong></span>
        <span>{pick(language, "Ödeme", "Payment")}: <strong>{agentPolicy?.paymentAsset ?? "SOL"}</strong></span>
        <span>{pick(language, "Ham veri", "Raw data")}: <strong>{agentPolicy?.rawDataAccess === false ? pick(language, "kapalı", "denied") : pick(language, "yükleniyor", "loading")}</strong></span>
      </div>
      <div className="agentActionGrid">
        {actions.map(({ actionType, description, icon: ActionIcon, title }) => (
          <button className="agentActionButton" disabled={running || (!capsule && actionType !== "payout_batch")} key={actionType} onClick={() => onRun(actionType)}>
            <ActionIcon size={17} />
            <span><strong>{running && busyAction === `agent:${actionType}` ? pick(language, "Çalışıyor", "Running") : title}</strong><small>{description}</small></span>
          </button>
        ))}
      </div>
      {lastResult && (
        <div className={`agentDecision ${lastResult.decision.status}`}>
          <span>{lastResult.decision.status}</span>
          <strong>{lastResult.event.action}</strong>
          <p>{lastResult.event.detail}</p>
          <small>{pick(language, "Durum değişikliği", "State changes")}: {lastResult.decision.stateChanges.join(", ") || pick(language, "denetim kaydı", "audit")}</small>
        </div>
      )}
      <div className="safeguardList">
        {(agentPolicy?.safeguards ?? []).slice(0, 3).map((item) => <span key={item}><Check size={13} />{item}</span>)}
      </div>
      <small className="agentRoleHint">{role === "owner" ? pick(language, "Katkıcı aksiyonları gizlilik, fiyat ve payout sınırlarıyla çalışır.", "Contributor actions run within privacy, pricing, and payout limits.") : pick(language, "Alıcı erişimi yalnızca ödeme doğrulamasından sonra açılır.", "Buyer access opens only after payment verification.")}</small>
    </section>
  );
}

function OwnerDashboard({ capsules, language, onOpenConnector, onSelect, stats, wallet }: { capsules: Capsule[]; language: Language; onOpenConnector: () => void; onSelect: (id: string) => void; stats: { listed: number; avgPrivacy: number; payoutPool: number; paid: number }; wallet: string | null }) {
  return (
    <section className="screen">
      <SectionHeader eyebrow={pick(language, "Kapsüllerim", "My capsules")} title={pick(language, "İçgörü kapsülleriniz", "Your insight capsules")}>
        <button className="primary" onClick={onOpenConnector}><Globe2 size={16} />{pick(language, "Uzantıyı aç", "Open extension")}</button>
      </SectionHeader>
      <div className="metricRow">
        <Metric label={pick(language, "Cüzdan", "Wallet")} value={wallet ? short(wallet) : pick(language, "Bağlı değil", "Not connected")} />
        <Metric label={pick(language, "Toplam kapsül", "Capsules")} value={capsules.length.toString()} />
        <Metric label={pick(language, "Gizlilik ort.", "Privacy avg.")} value={`${stats.avgPrivacy}%`} />
        <Metric label={pick(language, "Bekleyen gelir", "Pending revenue")} value={`${stats.payoutPool.toFixed(5)} SOL`} />
      </div>
      <div className="capsuleList">
        {!capsules.length && (
          <div className="emptyInline">
            <Database size={24} />
            <div>
              <strong>{pick(language, "Henüz kapsül yok.", "No capsule yet.")}</strong>
              <p>{pick(language, "İlk sinyal aktarımını Chrome uzantı panelinden başlatın.", "Start the first signal transfer from the Chrome extension panel.")}</p>
            </div>
          </div>
        )}
        {capsules.map((capsule) => (
          <button className="capsuleRow" key={capsule.id} onClick={() => onSelect(capsule.id)}>
            <span><strong>{capsule.title}</strong><small>{capsule.id} / {capsule.category}</small></span>
            <span>{capsule.privacyScore}% {pick(language, "gizlilik", "privacy")}</span>
            <span>{capsule.price} SOL</span>
            <span className={`status ${capsule.status}`}>{capsule.status}</span>
            <ChevronRight size={17} />
          </button>
        ))}
      </div>
    </section>
  );
}

function UploadReview({ analysis, busyAction, language, onMint, onOpenConnector, wallet, walletReady }: { analysis: AnalysisResult | null; busyAction: string | null; language: Language; onMint: () => void; onOpenConnector: () => void; wallet: string | null; walletReady: boolean }) {
  const allowedSites = [
    "127.0.0.1:4183/demo-shop",
    "localhost:4183/demo-shop",
    "127.0.0.1:5183/demo-shop",
    "localhost:5183/demo-shop",
  ];
  const collectedFields = ["capturedAt", "sourceDomain", "category", "action", "productLabel", "priceBand"];
  const blockedFields =
    language === "tr"
      ? ["şifre", "cookie", "form içeriği", "kart bilgisi", "kullanıcı adı", "tam URL"]
      : ["password", "cookie", "form content", "card data", "username", "full URL"];
  return (
    <section className="screen">
      <SectionHeader eyebrow={pick(language, "Consent connector", "Consent connector")} title={pick(language, "Connector ayarları", "Connector settings")}>
        <button className="primary" onClick={onOpenConnector} type="button">
          <Globe2 size={16} />
          {pick(language, "Uzantı panelini aç", "Open extension panel")}
        </button>
      </SectionHeader>
      {!analysis ? (
        <div className="connectorControlPanel">
          <article className="connectorCommandHero">
            <div className="connectorOrbit"><Globe2 size={30} /><span /></div>
            <p className="eyebrow">CONSTELLA CHROME CONNECTOR</p>
            <h3>{pick(language, "Veri aktarımı uzantı panelinden başlar.", "Signal transfer starts from the extension panel.")}</h3>
            <p>{pick(language, "Bu ekran web tarafındaki ayar özetidir. İzin açma, site kontrolü, yerel kuyruk ve Constella'ya aktarım Chrome uzantısının kendi panelinden yönetilir.", "This screen is the web-side settings summary. Consent, site control, local queue, and transfer to Constella are managed from the Chrome extension panel.")}</p>
            <div className="connectorActionRow">
              <button className="primary connectorAction" onClick={onOpenConnector} type="button"><Globe2 size={16} />{pick(language, "Uzantı ayarlarını aç", "Open extension settings")}</button>
              <span>{pick(language, "Kontrollü site de uzantı panelinden açılır.", "The controlled site opens from the extension panel.")}</span>
            </div>
            <div className="connectorStatusStrip">
              <span><strong>{pick(language, "Cüzdan", "Wallet")}</strong>{wallet ? short(wallet) : pick(language, "bağlı değil", "not connected")}</span>
              <span><strong>{pick(language, "Toplama", "Collection")}</strong>{pick(language, "varsayılan kapalı", "off by default")}</span>
              <span><strong>{pick(language, "Depolama", "Storage")}</strong>chrome.storage.local</span>
            </div>
          </article>

          <div className="connectorSettingsGrid">
            <article className="connectorSettingCard">
              <div className="connectorCardHeader">
                <span><ShieldCheck size={17} /></span>
                <div>
                  <p className="eyebrow">{pick(language, "İzin verilen siteler", "Allowed sites")}</p>
                  <h3>{pick(language, "Sadece kontrollü alan", "Controlled scope only")}</h3>
                </div>
              </div>
              <div className="connectorAllowedSites">
                {allowedSites.map((site) => <span key={site}><Check size={14} />{site}</span>)}
              </div>
            </article>

            <article className="connectorSettingCard">
              <div className="connectorCardHeader">
                <span><Database size={17} /></span>
                <div>
                  <p className="eyebrow">{pick(language, "Toplanan metadata", "Captured metadata")}</p>
                  <h3>{pick(language, "Minimum sinyal alanları", "Minimum signal fields")}</h3>
                </div>
              </div>
              <div className="connectorChipGrid">
                {collectedFields.map((field) => <span key={field}>{field}</span>)}
              </div>
            </article>

            <article className="connectorSettingCard wide">
              <div className="connectorCardHeader">
                <span><LockKeyhole size={17} /></span>
                <div>
                  <p className="eyebrow">{pick(language, "Gizlilik sınırı", "Privacy boundary")}</p>
                  <h3>{pick(language, "Asla alınmayan alanlar", "Never collected")}</h3>
                </div>
              </div>
              <div className="connectorBlockedGrid">
                {blockedFields.map((field) => <span key={field}>{field}</span>)}
              </div>
              <p>{pick(language, "Aktarım sonrası extension içindeki yerel kuyruk otomatik temizlenir.", "After transfer, the extension local queue is cleared automatically.")}</p>
            </article>
          </div>
        </div>
      ) : (
        <div className="grid two">
          <Panel title={pick(language, "Sinyal profili", "Signal profile")}>
            <KeyValue label={pick(language, "Kaynak", "Source")} value={pick(language, "Constella Chrome Connector", "Constella Chrome Connector")} />
            <KeyValue label={pick(language, "İlgi sinyali", "Interest signals")} value={analysis.rowCount.toLocaleString("tr-TR")} />
            <KeyValue label={pick(language, "Tespit edilen kolonlar", "Detected columns")} value={analysis.detectedColumns.join(", ")} />
            <KeyValue label={pick(language, "PII alanlari", "PII fields")} value={analysis.piiFields.join(", ")} />
            <KeyValue label={pick(language, "Maskelenen alanlar", "Masked fields")} value={analysis.maskedFields.join(", ")} />
            <KeyValue label={pick(language, "Profil kaynağı", "Profile source")} value={analysis.profileSource ?? "chrome-extension"} />
          </Panel>
          <Panel title={pick(language, "Otomasyon önerisi", "Agent recommendation")}>
            <div className="scorePair">
              <Metric label={pick(language, "Kalite", "Quality")} value={`${analysis.qualityScore}%`} />
              <Metric label={pick(language, "Gizlilik", "Privacy")} value={`${analysis.privacyScore}%`} />
            </div>
            <KeyValue label={pick(language, "Onerilen fiyat", "Suggested price")} value={`${analysis.suggestedPrice} SOL`} />
            <KeyValue label={pick(language, "Model", "Model")} value={analysis.modelReview?.modelVersion ?? pick(language, "model yükleniyor", "loading model")} />
            <KeyValue label={pick(language, "Gerçeklik skoru", "Authenticity score")} value={analysis.modelReview ? `${analysis.modelReview.authenticityScore}% / ${analysis.modelReview.predictedLabel}` : pick(language, "henüz yok", "not yet")} />
            <KeyValue label={pick(language, "Model risk flag", "Model risk flags")} value={analysis.modelReview?.riskFlags.length ? analysis.modelReview.riskFlags.join(", ") : pick(language, "risk flag yok", "no risk flags")} />
            <KeyValue label={pick(language, "İzin bayrakları", "Consent flags")} value={analysis.consentFlags.join(", ")} />
            <KeyValue label="Poseidon commitment" value={analysis.commitmentPreview} />
            <KeyValue label={pick(language, "Commitment şeması", "Commitment scheme")} value={analysis.privacyReview.commitmentScheme} />
            <KeyValue label={pick(language, "Açıklanan alanlar", "Disclosed fields")} value={analysis.privacyReview.selectiveDisclosure.disclosed.join(", ")} />
            <KeyValue label={pick(language, "Mühürlü alanlar", "Sealed fields")} value={analysis.privacyReview.selectiveDisclosure.sealed.join(", ")} />
            <button className="primary wide" onClick={onMint} disabled={busyAction === "mint" || !walletReady}>{busyAction === "mint" ? pick(language, "Kapsül oluşturuluyor", "Creating capsule") : walletReady ? pick(language, "Kapsül oluştur", "Create capsule") : pick(language, "Phantom DEVNET bağlayın", "Connect Phantom DEVNET")}</button>
          </Panel>
        </div>
      )}
    </section>
  );
}

function CapsuleDetail({
  agentPolicy,
  busyAction,
  capsule,
  language,
  lastAgentResult,
  onAgentAction,
  registry,
}: {
  agentPolicy: AgentPolicy | null;
  busyAction: string | null;
  capsule: Capsule;
  language: Language;
  lastAgentResult: AgentActionResponse | null;
  onAgentAction: (actionType: AgentActionType) => void;
  registry: AnchorRegistryDeployment | null;
}) {
  const anchor = capsule.chainAnchor;
  const anchorStatus =
    anchor?.mode === "submitted"
      ? pick(language, "Solana devnet'e yazıldı", "Submitted to Solana devnet")
      : pick(language, "Yerel kayıt / zincir anchor bekliyor", "Local record / chain anchor pending");
  return (
    <section className="screen">
      <SectionHeader eyebrow={pick(language, "Kapsül detayı", "Capsule detail")} title={capsule.title} />
      <div className="grid two">
        <Panel title={pick(language, "Kapsül kaydı", "Capsule record")}>
          <KeyValue label={pick(language, "Kapsül ID", "Capsule ID")} value={capsule.id} />
          <KeyValue label={pick(language, "Katkıcı", "Contributor")} value={capsule.owner} />
          <KeyValue label={pick(language, "Durum", "Status")} value={capsule.status} />
          <KeyValue label={pick(language, "Fiyat", "Price")} value={`${capsule.price} SOL`} />
          <KeyValue label={pick(language, "Zincir anchor", "Chain anchor")} value={anchorStatus} />
          <KeyValue label={pick(language, "Kayıt işlemi", "Registry tx")} value={capsule.txHash} />
          <KeyValue label={pick(language, "Kayıt kontratı", "Registry contract")} value={registry?.contractId ?? pick(language, "kayıt bilgisi yükleniyor", "loading registry deployment")} />
          {anchor?.operator && <KeyValue label={pick(language, "Anchor operator", "Anchor operator")} value={anchor.operator} />}
          {anchor?.capsuleIdHex && <KeyValue label={pick(language, "Zincir kapsül ID", "On-chain capsule ID")} value={anchor.capsuleIdHex} />}
          {anchor?.reason && <KeyValue label={pick(language, "Anchor notu", "Anchor note")} value={anchor.reason} />}
          {anchor?.explorerUrl && <a className="registryLink panelLink" href={anchor.explorerUrl} target="_blank" rel="noreferrer">{pick(language, "Kapsül tx'ini explorer'da aç", "Open capsule tx in explorer")}<ArrowRight size={15} /></a>}
        </Panel>
        <Panel title={pick(language, "Gizlilik ve bütünlük", "Privacy and integrity")}>
          <KeyValue label="Poseidon commitment" value={capsule.commitment} />
          <KeyValue label="Protocol" value={`${capsule.privacy.protocol} / ${capsule.privacy.network}`} />
          <KeyValue label={pick(language, "Commitment şeması", "Commitment scheme")} value={capsule.privacy.commitmentScheme} />
          <KeyValue label={pick(language, "Kontrat adaptörü", "Contract adapter")} value={capsule.privacy.contractAdapter} />
          <KeyValue label="Metadata hash" value={capsule.metadataHash} />
          <KeyValue label="License hash" value={capsule.licenseHash} />
          <KeyValue label={pick(language, "Gerçeklik skoru", "Authenticity score")} value={capsule.modelReview ? `${capsule.modelReview.authenticityScore}% / ${capsule.modelReview.predictedLabel}` : pick(language, "Model değerlendirmesi bekleniyor", "Model review is pending")} />
          <KeyValue label={pick(language, "Alıcıdan gizlenen", "Hidden from buyer")} value={pick(language, "Ham sinyal, PII ve kimlik bağlantısı", "Raw signal, PII, and identity link")} />
          <KeyValue label={pick(language, "Alıcının gördüğü", "Buyer sees")} value={pick(language, "Toplu rapor, model kartı, lisans ve makbuz", "Aggregate report, model card, license, and receipt")} />
        </Panel>
      </div>
      <Panel title={pick(language, "Koruma sınırları", "Safeguards")}>
        <div className="pillRow">
          <span>{pick(language, "Ham veri kapalı", "Raw data denied")}</span>
          <span>{pick(language, "Fiyat politika sınırında", "Policy-capped pricing")}</span>
          <span>{pick(language, "Rapor için ödeme gerekir", "Report requires payment")}</span>
          <span>{pick(language, "Katkıcı listelemeyi kapatabilir", "Contributor can revoke listing")}</span>
        </div>
      </Panel>
      <div className="grid two capsuleOperations">
        <AgentCommandCenter agentPolicy={agentPolicy} busyAction={busyAction} capsule={capsule} language={language} lastResult={lastAgentResult} onRun={onAgentAction} role="owner" />
        <AnchorRegistryCard language={language} registry={registry} />
      </div>
    </section>
  );
}

function Marketplace({ busyAction, capsules, language, onOpenVault, walletReady }: { busyAction: string | null; capsules: Capsule[]; language: Language; onOpenVault: (id: string) => void; walletReady: boolean }) {
  return (
    <section className="screen">
      <SectionHeader eyebrow={pick(language, "İçgörü Pazarı", "Insight Market")} title={pick(language, "Lisanslanabilir cohort raporları", "Licensable cohort reports")}>
        <div className="marketSummary"><span>{capsules.length} {pick(language, "kapsül", "capsules")}</span><span>{pick(language, "ham veri açılmaz", "raw data stays sealed")}</span></div>
      </SectionHeader>
      <div className="marketGrid">
        {!capsules.length && (
          <div className="emptyInline marketEmpty">
            <ShoppingBag size={24} />
            <div>
              <strong>{pick(language, "Pazarda henüz kapsül yok.", "No capsule in the market yet.")}</strong>
              <p>{pick(language, "Katkıcılar kapsül listelediğinde burada görünür.", "Capsules appear here after contributors list them.")}</p>
            </div>
          </div>
        )}
        {capsules.map((capsule) => (
          <article className="marketCard" key={capsule.id}>
            <div className="cardTop"><span className={`status ${capsule.status}`}>{capsule.status}</span><strong>{capsule.price} SOL</strong></div>
            <div><p>{capsule.category}</p><h3>{capsule.title}</h3></div>
            <div className="miniMetrics">
              <span>{capsule.qualityScore}% {pick(language, "kalite", "quality")}</span>
              <span>{capsule.privacyScore}% {pick(language, "gizlilik", "privacy")}</span>
              <span>{capsule.contributors} {pick(language, "katkıcı", "contributors")}</span>
            </div>
            <div className="actionRow">
              <button className="secondary" onClick={() => onOpenVault(capsule.id)}>{pick(language, "Detayları gör", "View details")}</button>
              <button className="primary" onClick={() => onOpenVault(capsule.id)} disabled={Boolean(busyAction) || !walletReady}>{walletReady ? pick(language, "Ödeme seçenekleri", "Payment options") : pick(language, "Phantom DEVNET gerekli", "Phantom DEVNET required")}</button>
            </div>
          </article>
        ))}
      </div>
    </section>
  );
}

function InsightVault({
  report,
  busyAction,
  capsule,
  language,
  onPay,
  paymentIntent,
  walletReady,
  walletSource,
}: {
  report: Insight | null;
  busyAction: string | null;
  capsule: Capsule;
  language: Language;
  onPay: () => void;
  paymentIntent?: PaymentIntent;
  walletReady: boolean;
  walletSource: "wallet" | "demo" | null;
}) {
  if (!report) {
    return (
      <section className="screen">
        <div className="vaultLocked">
          <div className="vaultHero">
            <p className="eyebrow">{pick(language, "Ödeme doğrulaması gerekli", "Payment verification required")}</p>
            <h2>{capsule.title}</h2>
            <p>{pick(language, "Rapor ödeme doğrulanana kadar kapalıdır. Bu aşamada yalnızca lisans koşulları ve özet bilgiler görünür.", "The report stays locked until payment is verified. Only license terms and summary details are visible at this step.")}</p>
            <span className="inlineProof">{pick(language, "ham veri açılmaz", "raw data stays sealed")}</span>
          </div>
          <div className="paymentPanel">
            <span className="panelTag">{pick(language, "ödeme seçenekleri", "payment options")}</span>
            <KeyValue label="Endpoint" value={`/api/insights/${capsule.id}/report`} />
            <KeyValue label={pick(language, "Gerekli varlık", "Required asset")} value="SOL / Solana" />
            <div className={walletReady ? "paymentModeNotice real" : "paymentModeNotice demo"}>
              <strong>
                {walletReady
                  ? pick(language, "Phantom DEVNET hazır", "Phantom DEVNET ready")
                  : walletSource === "wallet"
                    ? pick(language, "Phantom ağını DEVNET yapın", "Switch Phantom to DEVNET")
                    : pick(language, "Phantom DEVNET gerekli", "Phantom DEVNET required")}
              </strong>
              <span>
                {walletReady
                  ? pick(language, "Bu yol Phantom imzası ister ve Solana RPC devnet üzerinde SOL transferi doğrular.", "This path requests a Phantom signature and verifies the SOL transfer on Solana RPC devnet.")
                  : pick(language, "DEMO cüzdanı ve demo kanıtı kabul demosunda rapor kilidini açmaz.", "The test wallet and demo proofs do not unlock reports in the acceptance demo.")}
              </span>
            </div>
            <div className="settlementChoiceGrid">
              <article className="settlementChoice">
                <div><span>{pick(language, "Standart", "Standard")}</span><strong>{pick(language, "Zincir üstü SOL", "On-chain SOL")}</strong></div>
                <p>{pick(language, "Phantom ile imzalanır. Gönderen adresi, miktar ve alıcı adresi Solana üzerinde görülebilir.", "Signed with Phantom. Sender address, amount, and receiver are visible on Solana.")}</p>
                <button className="primary" onClick={onPay} disabled={busyAction === `pay:${capsule.id}` || !walletReady}>{busyAction === `pay:${capsule.id}` ? pick(language, "Doğrulanıyor", "Verifying") : walletReady ? `${capsule.price} SOL ${pick(language, "imzala", "sign")}` : pick(language, "Phantom DEVNET gerekli", "Phantom DEVNET required")}</button>
              </article>
            </div>
            <KeyValue label={pick(language, "Standart ödeme servisi", "Standard payment service")} value="/api/payments/x402/intent -> /api/payments/x402/verify" />
            <KeyValue label={pick(language, "Standart alıcı adresi", "Standard receiver")} value={paymentIntent?.receiver ?? "—"} />
            <KeyValue label={pick(language, "Alıcının erişeceği içerik", "Buyer receives")} value={pick(language, "Toplu rapor ve lisans belgesi", "Aggregate report and license document")} />
            <KeyValue label={pick(language, "Paylaşılmayacak içerik", "Buyer does not receive")} value={pick(language, "Ham satırlar, e-posta, telefon ve doğrudan kimlik bağlantısı", "Raw rows, email, phone, direct identity link")} />
          </div>
        </div>
      </section>
    );
  }
  return (
    <section className="screen">
      <SectionHeader eyebrow={pick(language, "Rapor erişimi açık", "Report access unlocked")} title={capsule.title}><span className="status paid">{pick(language, "ödendi", "paid")}</span></SectionHeader>
      <div className="grid two">
        <Panel title={pick(language, "Satın alınan rapor", "Purchased report")}>
          <p className="reportText">{pick(language, "Kalite / Gizlilik / Özgünlük", "Quality / Privacy / Authenticity")}: {[report.qualityScore,report.privacyScore,report.authenticityScore].join(" / ")}</p>
          <div className="barChart" aria-label={pick(language, "Rapor skorları", "Report scores")}>{[report.qualityScore,report.privacyScore,report.authenticityScore].map((score,i)=><span key={i} style={{height:score+"%"}} />)}</div>
        </Panel>
        <Panel title={pick(language, "Ödeme makbuzu", "Payment receipt")}>
          <div className={capsule.paymentSettlementMode === "solana-devnet-payment" ? "paymentModeNotice real" : "paymentModeNotice demo"}>
            <strong>
              {capsule.paymentSettlementMode === "solana-devnet-payment"
                ? pick(language, "Phantom imzalı devnet ödeme", "Phantom-signed devnet payment")
                : pick(language, "Etiketli demo makbuzu", "Labeled demo receipt")}
            </strong>
            <span>
              {capsule.paymentSettlementMode === "solana-devnet-payment"
                ? pick(language, "Bu rapor gerçek Phantom imzası ve Solana RPC doğrulamasıyla açıldı.", "This report unlocked with a real Phantom signature and Solana RPC verification.")
                : pick(language, "Bu rapor test kanıtıyla açıldı. Phantom popup'ı veya gerçek SOL transferi yoktur.", "This report unlocked with a test proof. There is no Phantom popup or real SOL transfer.")}
            </span>
          </div>
          <a className="registryLink" target="_blank" rel="noreferrer" href={"https://explorer.solana.com/tx/"+report.accessTxHash+"?cluster=devnet"}>{pick(language,"Ödemeyi görüntüle","View payment")}</a>
          <KeyValue label={pick(language, "Alıcı kimliği", "Buyer identity")} value={report.accessBuyer} />
          <KeyValue label={pick(language, "Settlement", "Settlement")} value={capsule.paymentSettlementMode ?? "pending"} />
          <KeyValue label={pick(language, "Odeme tutari", "Payment amount")} value={capsule.paymentAmount ? `${capsule.paymentAmount} ${capsule.paymentAsset ?? "SOL"}` : `${capsule.price} SOL`} />
          <KeyValue label="Receiver" value={capsule.paymentReceiver ?? "pending"} />
          <KeyValue label="Memo" value={capsule.paymentMemo ?? "pending"} />
          <KeyValue label="License hash" value={capsule.licenseHash} />
          <KeyValue label="Report endpoint" value={`/api/insights/${capsule.id}/report`} />
          <KeyValue label={pick(language, "Ham veri", "Raw data")} value={pick(language, "Açıklanmadı", "Not disclosed")} />
        </Panel>
      </div>
    </section>
  );
}

function ProofCenter({ agentEvents, capabilities, capsule, language, registry, verification }: { agentEvents: AgentEvent[]; capabilities: PrivacyCapabilities | null; capsule: Capsule; language: Language; registry: AnchorRegistryDeployment | null; verification: PrivacyVerification | null }) {
  return (
    <section className="screen">
      <SectionHeader eyebrow={pick(language, "Doğrulama", "Verification")} title={pick(language, "Kapsül doğrulama kayıtları", "Capsule verification records")} />
      <div className="proofInfrastructure">
        <AnchorRegistryCard language={language} registry={registry} />
        <PrivacyCapabilityCard capabilities={capabilities} language={language} verification={verification} />
      </div>
      <div className="grid two">
        <Panel title={pick(language, "Teknik kayıt özeti", "Technical record summary")}>
          <KeyValue label={pick(language, "Kapsül", "Capsule")} value={capsule.id} />
          <KeyValue label="Commitment" value={capsule.commitment} />
          <KeyValue label={pick(language, "Commitment şeması", "Commitment scheme")} value={capsule.privacy.commitmentScheme} />
          <KeyValue label={pick(language, "Poseidon girdileri", "Poseidon inputs")} value={`${capsule.privacy.commitmentInputCount} BN254 field elements / salt + nullifier ${pick(language, "mühürlü", "sealed")}`} />
          <KeyValue label="Metadata hash" value={capsule.metadataHash} />
          <KeyValue label="License hash" value={capsule.licenseHash} />
          <KeyValue label={pick(language, "Kapsül tx", "Capsule tx")} value={capsule.txHash} />
          <KeyValue label="Access tx" value={capsule.accessTxHash ?? pick(language, "henüz ödenmedi", "not paid yet")} />
          <KeyValue label={pick(language, "Ödeme durumu", "Payment settlement")} value={capsule.paymentSettlementMode ?? pick(language, "henüz yok", "not yet")} />
          <KeyValue label={pick(language, "Ödeme alıcısı", "Payment receiver")} value={capsule.paymentReceiver ?? pick(language, "henüz yok", "not yet")} />
        </Panel>
        <Panel title={pick(language, "Selective disclosure", "Selective disclosure")}>
          <DisclosureMap disclosure={capsule.privacy.selectiveDisclosure} language={language} />
        </Panel>
      </div>
      <Panel title={pick(language, "Otomasyon denetim kaydı", "Automation audit log")}><EventList events={agentEvents} language={language} /></Panel>
    </section>
  );
}

function downloadDossierJson(data: DossierData) {
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = data.export?.fileName ?? `${data.capsuleId.toLowerCase()}-data-rights-dossier.json`;
  link.click();
  URL.revokeObjectURL(url);
}

function Dossier({ busyAction, capsule, dossier, language }: { busyAction: string | null; capsule: Capsule; dossier?: DossierData; language: Language }) {
  if (!dossier) {
    return <LoadingState language={language} title={pick(language, "Lisans belgesi hazırlanıyor.", "Loading license document from the API.")} />;
  }
  const data = dossier;
  const checklist =
    data.verificationChecklist ?? [
      { label: "Raw rows are not returned", passed: true },
      { label: "Poseidon commitment is attached", passed: data.commitment.startsWith("poseidon_bn254_0x") },
      { label: "License hash is present", passed: Boolean(data.licenseHash) },
    ];

  return (
    <section className="screen">
      <SectionHeader eyebrow={pick(language, "Lisans Belgesi", "License document")} title={pick(language, "Rapor erişim şartları ve işlem kayıtları", "Report access terms and receipts")}>
        <div className="actionRow">
          <button className="secondary" onClick={() => window.print()}><FileCheck2 size={16} />{pick(language, "PDF olarak yazdir", "Print to PDF")}</button>
          <button className="primary" onClick={() => downloadDossierJson(data)}><BookOpenCheck size={16} />{pick(language, "JSON indir", "Download JSON")}</button>
        </div>
      </SectionHeader>
      <div className="dossierHeroCard">
        <div>
          <p className="eyebrow">{data.version ?? "phase-10-data-rights-dossier-v1"}</p>
          <h2>{data.export?.printableTitle ?? `Constella License Document - ${data.capsuleId}`}</h2>
          <p>{pick(language, "Bu belge ham veriyi açmaz. İzin kapsamı, maskeleme özeti, lisans şartları ve ödeme makbuzunu gösterir.", "This document does not reveal raw data. It shows consent scope, masking summary, license terms, and payment receipt.")}</p>
        </div>
        <div className="dossierStamp">
          <span>{busyAction === "dossier" ? pick(language, "yükleniyor", "loading") : pick(language, "Hazır", "Ready")}</span>
          <strong>{data.dossierId ?? data.capsuleId}</strong>
          <small>{data.issuedAt ? new Date(data.issuedAt).toLocaleString(language === "tr" ? "tr-TR" : "en-US") : pick(language, "yerel preview", "local preview")}</small>
        </div>
      </div>
      <div className="dossierGrid">
        <Panel title={pick(language, "Kapsül özeti", "Capsule summary")}>
          <KeyValue label={pick(language, "Kapsül ID", "Capsule ID")} value={data.capsuleId} />
          <KeyValue label={pick(language, "Başlık", "Title")} value={data.subject?.title ?? capsule.title} />
          <KeyValue label={pick(language, "Kategori", "Category")} value={data.subject?.category ?? capsule.category} />
          <KeyValue label={pick(language, "Katkıcı", "Contributor")} value={data.subject?.owner ?? capsule.owner} />
          <KeyValue label={pick(language, "Fiyat", "Price")} value={`${data.subject?.priceSol ?? capsule.price} SOL`} />
          <KeyValue label={pick(language, "Skorlar", "Scores")} value={`${data.subject?.qualityScore ?? capsule.qualityScore}% quality / ${data.subject?.privacyScore ?? capsule.privacyScore}% privacy`} />
        </Panel>
        <Panel title={pick(language, "Consent ve lisans", "Consent and license")}>
          <KeyValue label={pick(language, "İzin özeti", "Consent summary")} value={data.consentSummary} />
          <KeyValue label={pick(language, "Ham veri erişimi", "Raw-data access")} value={data.consent?.rawDataAccess === false ? pick(language, "kapalı", "denied") : pick(language, "kapalı", "denied")} />
          <KeyValue label="License hash" value={data.licenseHash} />
          <KeyValue label="Metadata hash" value={data.license?.metadataHash ?? capsule.metadataHash} />
          <div className="dossierTagList">{(data.license?.restrictions ?? ["no resale", "no raw export"]).map((item) => <span key={item}>{item}</span>)}</div>
        </Panel>
        <Panel title={pick(language, "Privacy proof", "Privacy proof")}>
          <KeyValue label={pick(language, "Teknik", "Technique")} value={data.privacyTechnique} />
          <KeyValue label="Poseidon commitment" value={data.commitment} />
          <KeyValue label={pick(language, "Verifier state", "Verifier state")} value={data.privacyProof?.verifierState ?? data.privacy.verifierState} />
          <KeyValue label={pick(language, "Kimden gizli", "Hidden from")} value={(data.privacyProof?.hiddenFrom ?? ["buyer", "public chain"]).join(", ")} />
          <KeyValue label={pick(language, "Mühürlü alanlar", "Sealed fields")} value={(data.privacyProof?.hiddenFields ?? data.selectiveDisclosure.sealed).join(", ")} />
        </Panel>
        <Panel title={pick(language, "Solana ve ödeme kanıtı", "Solana and payment proof")}>
          <KeyValue label="Network" value={data.solanaProof?.network ?? "devnet"} />
          <KeyValue label="Registry contract" value={data.solanaProof?.registryContractId ?? "loading"} />
          <KeyValue label={pick(language, "Kapsül tx", "Capsule tx")} value={data.solanaProof?.capsuleTxHash ?? data.txHash} />
          <KeyValue label="Access tx" value={data.solanaProof?.accessTxHash ?? data.paymentReceipt?.accessTxHash ?? pick(language, "henüz yok", "not yet")} />
          <KeyValue label={pick(language, "Ödeme durumu", "Settlement")} value={data.paymentReceipt?.settlementMode ?? pick(language, "henüz yok", "not yet")} />
          <KeyValue label="Memo" value={data.paymentReceipt?.memo ?? data.solanaProof?.paymentMemo ?? pick(language, "henüz yok", "not yet")} />
        </Panel>
        <Panel title={pick(language, "Otomasyon denetimi", "Agent audit")}>
          <p className="panelCopy">{data.agentAudit?.summary ?? pick(language, "Bu kapsül için henüz otomasyon kaydı yok.", "No automation event has been attached to this capsule yet.")}</p>
          <EventList events={data.agentAudit?.events?.length ? data.agentAudit.events : []} language={language} />
        </Panel>
        <Panel title={pick(language, "Verification checklist", "Verification checklist")}>
          <div className="checklistGrid">
            {checklist.map((item) => <span className={item.passed ? "passed" : ""} key={item.label}>{item.passed ? <Check size={14} /> : <X size={14} />}{item.label}</span>)}
          </div>
          <KeyValue label={pick(language, "Model durumu", "Model status")} value={data.modelCard?.trainingStatus ?? "phase-13-stretch"} />
          <KeyValue label={pick(language, "Model versiyonu", "Model version")} value={data.modelCard?.modelVersion ?? "loading"} />
          <KeyValue label={pick(language, "Gerçeklik skoru", "Authenticity score")} value={data.modelCard?.capsuleModelReview ? `${data.modelCard.capsuleModelReview.authenticityScore}% / ${data.modelCard.capsuleModelReview.predictedLabel}` : pick(language, "Model değerlendirmesi bekleniyor", "Model review is pending")} />
          <KeyValue label={pick(language, "Payout", "Payout")} value={data.payout ? `${data.payout.payoutPool.toFixed(5)} SOL / ${data.payout.eventId}` : "85% contributor pool"} />
        </Panel>
      </div>
    </section>
  );
}

function NoCapsuleState({ language, marketplace = false, onUpload }: { language: Language; marketplace?: boolean; onUpload: () => void }) {
  return (
    <section className="screen">
      <div className="emptyState">
        {marketplace ? <ShoppingBag size={30} /> : <Database size={30} />}
        <p className="eyebrow">{marketplace ? pick(language, "İçgörü Pazarı", "Insight Market") : pick(language, "İçgörü kapsülü", "Insight capsule")}</p>
        <h2>{marketplace ? pick(language, "Henüz incelenecek kapsül yok.", "There is no capsule to inspect yet.") : pick(language, "Henüz kapsül oluşturulmadı.", "No capsule has been created yet.")}</h2>
        <p>{marketplace ? pick(language, "Katkıcılar kapsül listelediğinde burada görünür.", "Capsules appear here after contributors list them.") : pick(language, "İlk kapsül için connector uzantısından sinyal aktarın.", "Transfer signals from the connector extension to create your first capsule.")}</p>
        <button className="primary" onClick={onUpload}>{marketplace ? pick(language, "Pazara dönün", "Return to market") : pick(language, "Uzantıyı aç", "Open extension")}<ArrowRight size={16} /></button>
      </div>
    </section>
  );
}

function LoadingState({ language, title }: { language: Language; title: string }) {
  return (
    <section className="screen">
      <div className="emptyState">
        <Activity size={30} />
        <p className="eyebrow">API</p>
        <h2>{title}</h2>
        <p>{pick(language, "Servis yanıtı hazırlanıyor. Bu işlem birkaç saniye sürebilir.", "The service response is being prepared. This may take a few seconds.")}</p>
      </div>
    </section>
  );
}

function Payouts({ busyAction, capsules, language, onPrepare, prepared, summary }: { busyAction: string | null; capsules: Capsule[]; language: Language; onPrepare: () => void; prepared: boolean; summary: PayoutSummary | null }) {
  const total = summary?.payoutPool ?? capsules.reduce((sum, capsule) => sum + capsule.payoutPool, 0);
  const collectives = summary?.collectiveCapsules ?? [];
  const topContributors = summary?.topContributors ?? [];
  return (
    <section className="screen">
      <SectionHeader eyebrow={pick(language, "Gelir dağıtımı", "Revenue distribution")} title={pick(language, "Katılımcı kazançlarını yönetin.", "Contributor revenue split")}>
        <button className="primary" onClick={onPrepare} disabled={busyAction === "payout"}>{busyAction === "payout" ? pick(language, "Hazırlanıyor", "Preparing") : pick(language, "Ödeme grubunu hazırlayın", "Prepare payout batch")}</button>
      </SectionHeader>
      <div className="metricRow">
        <Metric label={pick(language, "Toplam havuz", "Total pool")} value={`${total.toFixed(5)} SOL`} />
        <Metric label={pick(language, "Toplu kapsül", "Collective capsules")} value={`${summary?.collectiveCount ?? capsules.length}`} />
        <Metric label={pick(language, "Katılımcı", "Contributors")} value={`${summary?.contributorCount ?? capsules.reduce((sum, capsule) => sum + capsule.contributors, 0)}`} />
        <Metric label={pick(language, "Grup durumu", "Batch")} value={summary?.batchStatus ?? (prepared ? pick(language, "hazır", "prepared") : pick(language, "bekliyor", "waiting"))} />
      </div>
      <div className="grid two">
        <Panel title={pick(language, "Dağıtım formülü", "Distribution formula")}>
          <KeyValue label={pick(language, "Katılımcı havuzu", "Contributor pool")} value={`${summary?.contributorPoolPercent ?? 85}%`} />
          <KeyValue label={pick(language, "Protokol ücreti", "Protocol fee")} value={`${summary?.protocolFeePercent ?? 10}%`} />
          <KeyValue label={pick(language, "Doğrulama ücreti", "Agent verification fee")} value={`${summary?.agentVerificationFeePercent ?? 5}%`} />
          <KeyValue label={pick(language, "Hazırlık durumu", "Prepared state")} value={prepared || summary?.prepared ? pick(language, "ödeme grubu hazır", "batch prepared") : pick(language, "bekliyor", "waiting")} />
          <KeyValue label="API event" value={summary?.eventId ?? pick(language, "henüz yüklenmedi", "not loaded yet")} />
          <KeyValue label="Anchor event" value={summary?.contractEvent ?? "PayoutRecorded"} />
          <KeyValue label="Registry" value={summary?.registryContractId ?? "loading"} />
        </Panel>
        <Panel title={pick(language, "Toplu ödeme durumu", "Collective payout state")}>
          <div className="payoutBatchCard">
            <span>{summary?.batchId ?? "batch pending"}</span>
            <strong>{`${total.toFixed(5)} SOL`}</strong>
            <small>{summary?.settlementNetwork ?? "devnet"} / {summary?.asset ?? "SOL"} / cap {summary?.dailyCapSol ?? 0.5} SOL</small>
          </div>
          <div className="payoutSafeguards">
            {(summary?.safeguards ?? [pick(language, "Ödeme grubu hazırlık durumundadır; gerçek transfer için yetkilendirme gerekir.", "Payout batch is prepared state; production transfer requires authorization.")]).map((item) => <span key={item}><Check size={13} />{item}</span>)}
          </div>
        </Panel>
      </div>
      <Panel title={pick(language, "Toplu kapsüller", "Collective capsules")}>
        <div className="collectiveGrid">
          {(collectives.length ? collectives : capsules.map((capsule) => ({
            collectiveId: `local-${capsule.id}`,
            capsuleId: capsule.id,
            title: capsule.title,
            status: capsule.buyerAccess ? "payable" : "forecast",
            contributorCount: capsule.contributors,
            payoutPool: capsule.payoutPool,
            saleAmountSol: capsule.price,
            qualityScore: capsule.qualityScore,
            privacyScore: capsule.privacyScore,
            payoutEvent: { eventId: "local", contractEvent: "PayoutRecorded", txHash: capsule.txHash },
            contributorShares: [],
          }))).map((collective) => (
            <article className="collectiveCard" key={collective.collectiveId}>
              <div><span className={`status ${collective.status === "payable" ? "paid" : "reviewed"}`}>{collective.status}</span><strong>{collective.payoutPool.toFixed(5)} SOL</strong></div>
              <h3>{collective.title}</h3>
              <p>{collective.capsuleId} / {collective.contributorCount} {pick(language, "katılımcı", "contributors")}</p>
              <div className="miniMetrics">
                <span>{collective.qualityScore}% {pick(language, "kalite", "quality")}</span>
                <span>{collective.privacyScore}% {pick(language, "gizlilik", "privacy")}</span>
                <span>{collective.payoutEvent.contractEvent}</span>
              </div>
              <small>{collective.payoutEvent.eventId}</small>
            </article>
          ))}
        </div>
      </Panel>
      <Panel title={pick(language, "Katkı skorları ve ödeme satırları", "Contribution score and payout lines")}>
        <div className="contributorTable">
          {(topContributors.length ? topContributors : []).map((share) => (
            <article key={`${share.collectiveId}-${share.contributorId}`}>
              <span><strong>{share.label}</strong><small>{share.capsuleId} / {share.contributorCount} {pick(language, "katılımcı", "contributors")}</small></span>
              <span>{share.contributionScore.toFixed(2)} score</span>
              <span>{share.payoutPercent.toFixed(2)}%</span>
              <strong>{share.payoutAmountSol.toFixed(5)} SOL</strong>
            </article>
          ))}
          {!topContributors.length && <p className="panelCopy">{pick(language, "Ödeme özeti hazırlandığında katılımcı satırları burada görünür.", "Contributor cohort rows appear here after the payout summary loads.")}</p>}
        </div>
      </Panel>
    </section>
  );
}

function ProfileSettings({
  currentProfile,
  language,
  role,
  wallet,
  walletSource,
}: {
  currentProfile: LocalProfile | null;
  language: Language;
  role: WorkspaceRole;
  wallet: string | null;
  walletSource: "wallet" | "demo" | null;
}) {
  const joinedAt = currentProfile?.joinedAt
    ? new Date(currentProfile.joinedAt).toLocaleDateString(language === "tr" ? "tr-TR" : "en-US")
    : pick(language, "yerel oturum", "local session");
  return (
    <section className="screen profileScreen">
      <SectionHeader eyebrow={pick(language, "Hesap", "Account")} title={pick(language, "Bilgilerim", "Profile")}>
        <span className="status paid">{role === "owner" ? pick(language, "Katkıcı", "Contributor") : pick(language, "Alıcı", "Buyer")}</span>
      </SectionHeader>
      <div className="profileGrid">
        <Panel title={pick(language, "Cüzdan hesabı", "Wallet account")}>
          <KeyValue label={pick(language, "Cüzdan adresi", "Wallet address")} value={wallet ?? pick(language, "bağlı değil", "not connected")} />
          <KeyValue label={pick(language, "Rol", "Role")} value={role === "owner" ? pick(language, "Katkıcı", "Contributor") : pick(language, "Alıcı", "Buyer")} />
          <KeyValue label={pick(language, "Kaynak", "Source")} value={walletSource === "wallet" ? "Phantom" : walletSource === "demo" ? pick(language, "DEMO cüzdanı", "DEMO wallet") : pick(language, "yok", "none")} />
          <KeyValue label={pick(language, "Kayıt tarihi", "Joined")} value={joinedAt} />
        </Panel>
        <Panel title={pick(language, "Davet kodları", "Invite codes")}>
          <p className="panelCopy">{pick(language, "Bu kod tek kullanımlık davet olarak verilir. Yeni kullanıcı aynı kodla yalnızca bir kez kayıt olabilir.", "This code is used as a one-time invite. A new user can register with it only once.")}</p>
          <div className="referralCodeBox">
            <span>{pick(language, "Referans kodunuz", "Your referral code")}</span>
            <strong>{currentProfile?.referralCode ?? pick(language, "Kayıt sonrası oluşur", "Created after registration")}</strong>
          </div>
          <KeyValue label={pick(language, "Kullandığınız davet", "Invite used")} value={currentProfile?.inviteCode ?? pick(language, "henüz yok", "not yet")} />
        </Panel>
        <Panel title={pick(language, "Rol sınırları", "Role boundaries")}>
          <div className="checklistGrid">
            <span className="passed"><Check size={14} />{pick(language, "Bir cüzdan tek rolle kayıt olur.", "One wallet is registered with one role.")}</span>
            <span className="passed"><Check size={14} />{pick(language, "Katkıcı kendi kapsülünü satın alma ekranında görmez.", "Contributors do not buy their own capsules.")}</span>
            <span className="passed"><Check size={14} />{pick(language, "Alıcı ham veri yerine rapor erişimi alır.", "Buyers receive report access, not raw data.")}</span>
          </div>
        </Panel>
      </div>
    </section>
  );
}

function WalletIdentityCard({ balance, busyAction, language, onConnect, onDemo, onDisconnect, walletState }: { balance: WalletBalanceState; busyAction: string | null; language: Language; onConnect: () => void; onDemo: () => void; onDisconnect: () => void; walletState: ReturnType<typeof useSolanaWallet> }) {
  const { identity, status } = walletState;
  const networkReady = identity ? identity.source === "wallet" && identity.network.toUpperCase() === SOLANA_DEVNET.network : undefined;
  const balanceValue = balance.solBalance ? `${balance.solBalance} SOL` : balance.status.replace("-", " ");
  const title = identity?.source === "wallet" ? pick(language, "Phantom bağlı", "Phantom connected") : identity?.source === "demo" ? pick(language, "DEMO kimliği", "DEMO identity") : status === "missing" ? pick(language, "Phantom bulunamadı", "Phantom not detected") : pick(language, "Cüzdan bağlı değil", "Wallet not connected");
  return (
    <section className={`walletIdentityCard compactWallet ${identity ? "active" : ""} ${networkReady === false ? "warning" : ""}`}>
      <div className="walletIdentityLead">
        <p className="eyebrow">{pick(language, "Cüzdan", "Wallet")}</p>
        <div className="identityTitle"><span className={`identityPulse ${status}`} /><strong>{title}</strong></div>
      </div>
      <div className="identityFacts">
        <IdentityFact label={pick(language, "Açık anahtar", "Public key")} value={identity ? short(identity.address) : pick(language, "bağlı değil", "not connected")} />
        <IdentityFact label={pick(language, "Ağ", "Network")} value={identity?.network ?? "DEVNET"} tone={networkReady === false ? "warning" : "normal"} />
        <IdentityFact label={pick(language, "SOL bakiyesi", "SOL balance")} value={balanceValue} />
        <IdentityFact label={pick(language, "Kaynak", "Source")} value={identity?.source ?? pick(language, "yok", "none")} />
      </div>
      <div className="identityActions">
        {!identity && <button className="primary" onClick={onConnect} disabled={busyAction === "wallet-connect" || status === "checking"}>{busyAction === "wallet-connect" ? pick(language, "Açılıyor", "Opening") : pick(language, "Phantom bağla", "Connect Phantom")}</button>}
        {identity?.source !== "demo" && <button className="secondary" onClick={onDemo}>{pick(language, "DEMO", "DEMO")}</button>}
        {identity && <button className="textButton" onClick={onDisconnect}>{pick(language, "Bağlantıyı temizle", "Clear wallet")}</button>}
      </div>
      {identity?.source === "demo" && <p className="walletIdentityHint">{pick(language, "Bu kimlik zincir işlemi imzalamaz. Ödeme ve kapsül için Phantom DEVNET bağlayın.", "This identity does not sign chain transactions. Connect Phantom DEVNET for payment and capsule actions.")}</p>}
      {identity?.source === "wallet" && networkReady === false && <p className="walletIdentityHint warning">{pick(language, "Phantom ağını DEVNET olarak değiştirin.", "Switch Phantom to DEVNET.")}</p>}
    </section>
  );
}

function AnchorRegistryCard({ language, registry }: { language: Language; registry: AnchorRegistryDeployment | null }) {
  return (
    <section className="registryCard">
      <div className="registryHeading">
        <BadgeCheck size={21} />
        <div><p className="eyebrow">{pick(language, "Zincir kaydı", "Chain record")}</p><h3>{registry?.status === "deployed" ? pick(language, "Canlı anchor hazır", "Live anchor ready") : pick(language, "Dağıtım bekleniyor", "Deployment pending")}</h3></div>
      </div>
      <p>{pick(language, "Bu kontrat ham veriyi tutmaz; kapsül hash'i, erişim lisansı ve payout olaylarını Solana devnet'te kanıtlar.", "This contract does not store raw data; it proves capsule hashes, access licenses, and payout events on Solana devnet.")}</p>
      <div className="registryFacts">
        <IdentityFact label="Network" value={registry?.network ?? "devnet"} />
        <IdentityFact label="Contract" value={registry ? short(registry.contractId) : "loading"} />
        <IdentityFact label="Deploy tx" value={registry ? registry.deployTxHash ? short(registry.deployTxHash) : "—" : "loading"} />
      </div>
      {registry && <a className="registryLink" href={registry.explorerUrl} target="_blank" rel="noreferrer">{pick(language, "Explorer'da açın", "Open explorer")}<ArrowRight size={15} /></a>}
    </section>
  );
}

function PrivacyCapabilityCard({ capabilities, language, verification }: { capabilities: PrivacyCapabilities | null; language: Language; verification: PrivacyVerification | null }) {
  return (
    <section className="privacyCapabilityCard">
      <div className="registryHeading">
        <ShieldCheck size={21} />
        <div><p className="eyebrow">{pick(language, "Gizlilik doğrulaması", "Privacy verification")}</p><h3>{capabilities ? "Poseidon BN254" : pick(language, "Gizlilik bilgisi yükleniyor", "Loading privacy capabilities")}</h3></div>
      </div>
      <p>{pick(language, "Commitment özel girdilerden yeniden hesaplanır. Ham satırlar ve gizli doğrulama girdileri açık servislere aktarılmaz.", "The commitment is recomputed from private witness inputs. Raw rows, salt, and nullifier preimages never enter the public API.")}</p>
      <div className={`verificationLine ${verification?.verified ? "verified" : ""}`}>
        <BadgeCheck size={18} />
        <span>{verification?.verified ? pick(language, "Özel girdiler commitment ile eşleşti", "Private witness matches the commitment") : pick(language, "Commitment doğrulaması bekleniyor", "Waiting for commitment verification")}</span>
      </div>
      <div className="registryFacts privacyFacts">
        <IdentityFact label="Network" value={capabilities?.network ?? "solana:devnet"} />
        <IdentityFact label="Host functions" value={capabilities?.poseidonHostFunctions ?? "loading"} />
        <IdentityFact label="Full ZK verifier" value={capabilities?.fullZkVerifier ?? "stretch"} />
      </div>
    </section>
  );
}

function DisclosureMap({ disclosure, language }: { disclosure: { disclosed: string[]; sealed: string[] }; language: Language }) {
  return (
    <div className="disclosureGrid">
      <div className="disclosureColumn">
        <span>{pick(language, "Lisans kapsamında açıklanan", "Licensed disclosure")}</span>
        <ul>{disclosure.disclosed.map((item) => <li key={item}><Check size={14} />{item}</li>)}</ul>
      </div>
      <div className="disclosureColumn sealed">
        <span>{pick(language, "Mühürlü kalan", "Remains sealed")}</span>
        <ul>{disclosure.sealed.map((item) => <li key={item}><LockKeyhole size={14} />{item}</li>)}</ul>
      </div>
    </div>
  );
}

function ProtocolPreview({ language }: { language: Language }) {
  return (
    <div className="protocolPreview cleanLogoPreview" aria-label={pick(language, "Constella marka animasyonu", "Constella brand animation")}>
      <div className="heroVisualFrame brandScene">
        <video
          className="brandAnimation"
          src={import.meta.env.BASE_URL + "brand/constella-logo-animation.mp4"}
          poster={import.meta.env.BASE_URL + "brand/constella-wordmark-light.jpeg"}
          autoPlay
          muted
          loop
          playsInline
          preload="auto"
        />
      </div>
    </div>
  );
}

function PreferenceControls({ language, theme, toggleLanguage, toggleTheme }: { language: Language; theme: "light" | "dark"; toggleLanguage: () => void; toggleTheme: () => void }) {
  return (
    <div className="preferenceControls">
      <button className="iconButton languageButton" onClick={toggleLanguage} title={language === "tr" ? "Switch to English" : "Türkçeye geç"}><Globe2 size={17} /><span>{language.toUpperCase()}</span></button>
      <button className="iconButton" onClick={toggleTheme} title={pick(language, "Temayı değiştir", "Toggle theme")} aria-label={pick(language, "Temayı değiştir", "Toggle theme")}>{theme === "light" ? <Moon size={17} /> : <Sun size={17} />}</button>
    </div>
  );
}

function Brand({ compact = false }: { compact?: boolean }) {
  return (
    <div className={compact ? "brand compact" : "brand"}>
      <span className="brandMark" aria-hidden="true">
        <img className="brandLogoLight" src={import.meta.env.BASE_URL + "brand/constella-wordmark-light.jpeg"} alt="" />
        <img className="brandLogoDark" src={import.meta.env.BASE_URL + "brand/constella-logo-dark.jpeg"} alt="" />
      </span>
      <span className="brandText"><strong>Constella</strong><small>Data. Insights. Trust.</small></span>
    </div>
  );
}

function FeatureCard({ icon: Icon, text, title }: { icon: Icon; text: string; title: string }) {
  return <article className="featureCard"><span className="featureIcon"><Icon size={20} /></span><h3>{title}</h3><p>{text}</p></article>;
}

function RoleCard({ action, bullets, eyebrow, icon: Icon, onAction, title }: { action: string; bullets: string[]; eyebrow: string; icon: Icon; onAction: () => void; title: string }) {
  return <article className="roleCard"><span className="featureIcon"><Icon size={21} /></span><p className="eyebrow">{eyebrow}</p><h3>{title}</h3><ul>{bullets.map((bullet) => <li key={bullet}><Check size={15} />{bullet}</li>)}</ul><button className="secondary" onClick={onAction}>{action}<ArrowRight size={16} /></button></article>;
}

function StepCard({ number, text, title }: { number: string; text: string; title: string }) {
  return <article className="stepCard"><strong>{number}</strong><h3>{title}</h3><p>{text}</p></article>;
}

function TechLayer({ number, text, title }: { number: string; text: string; title: string }) {
  return <article className="techLayer"><strong>{number}</strong><h3>{title}</h3><p>{text}</p></article>;
}

function SectionHeader({ children, eyebrow, title }: { children?: React.ReactNode; eyebrow: string; title: string }) {
  return <div className="sectionHeader"><div><p className="eyebrow">{eyebrow}</p><h2>{title}</h2></div>{children && <div>{children}</div>}</div>;
}

function IdentityFact({ label, tone = "normal", value }: { label: string; tone?: "normal" | "warning"; value: string }) {
  return <div className={`identityFact ${tone}`}><span>{label}</span><strong>{value}</strong></div>;
}

function Panel({ children, title }: { children: React.ReactNode; title: string }) {
  return <section className="panel"><h3>{title}</h3>{children}</section>;
}

function Metric({ label, value }: { label: string; value: string }) {
  return <div className="metric"><span>{label}</span><strong>{value}</strong></div>;
}

function KeyValue({ label, value }: { label: string; value: string }) {
  return <div className="keyValue"><span>{label}</span><strong>{value}</strong></div>;
}

function EventList({ events, language }: { events: AgentEvent[]; language: Language }) {
  return (
    <div className="eventList">
      {!events.length && <p className="eventEmpty">{pick(language, "Henüz kayıtlı işlem yok.", "No activity yet.")}</p>}
      {events.slice(0, 6).map((event) => (
        <article className="event" key={event.id}>
          <div><strong>{event.agent}</strong><span>{event.time}</span></div>
          <p>{event.action}</p>
          <em>{event.detail}</em>
          <small className={`eventStatus ${event.status}`}>{event.decisionStatus ?? event.status}</small>
          {event.stateChanges?.length ? <small className="eventChanges">{event.stateChanges.join(", ")}</small> : null}
        </article>
      ))}
    </div>
  );
}
