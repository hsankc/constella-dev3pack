import { address, createClient } from "@solana/kit";
import { solanaRpc } from "@solana/kit-plugin-rpc";
import { walletSigner } from "@solana/kit-plugin-wallet";

export const SOLANA_DEVNET = { network: "DEVNET", rpcUrl: "https://api.devnet.solana.com" } as const;
export const walletClient = createClient().use(walletSigner({chain: "solana:devnet"}))
  .use(solanaRpc({ rpcUrl: SOLANA_DEVNET.rpcUrl, transactionConfig: {version: 0} }));
export type WalletIdentity = {address: string; network: string; source: "wallet" | "demo"};
export type WalletBalanceState = {status: "demo" | "ready" | "idle" | "loading" | "unavailable"; solBalance: string | null; detail: string};
export async function fetchNativeSolBalance(identity: WalletIdentity): Promise<WalletBalanceState> {
  if (identity.source === "demo") return {status:"demo",solBalance:null,detail:"DEMO"};
  try {
    const {value} = await walletClient.rpc.getBalance(address(identity.address), {commitment:"confirmed"}).send();
    return {status:"ready", solBalance:(Number(value)/1e9).toFixed(9), detail:"Solana devnet"};
  } catch { return {status:"unavailable",solBalance:null,detail:"Devnet RPC unavailable"}; }
}
