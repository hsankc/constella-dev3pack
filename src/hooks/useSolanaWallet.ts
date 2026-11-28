import {useMemo,useState} from "react";
import {useConnectedWallet, useWallets, useIsWalletReady} from "@solana/kit-plugin-wallet/react";
import {walletClient, type WalletIdentity} from "../solana";
import {demoWallet} from "../data";

export function useSolanaWallet() {
  const wallets = useWallets(walletClient);
  const connected = useConnectedWallet(walletClient);
  const ready = useIsWalletReady(walletClient);
  const [demo, setDemo] = useState<WalletIdentity | null>(null);
  const identity = useMemo<WalletIdentity | null>(()=>demo ?? (connected ? {address:connected.account.address, network:"DEVNET",source:"wallet"} : null),[demo,connected?.account.address]);
  async function connect() {
    const selected = wallets.find(w => w.name === "Phantom") ?? wallets[0];
    if (!selected) throw new Error("Open Phantom or another Wallet Standard wallet on devnet.");
    const [account] = await walletClient.wallet.connect(selected);
    if (!account) throw new Error("Wallet returned no account.");
    setDemo(null);
    return {address:account.address,network:"DEVNET",source:"wallet" as const};
  }
  return {identity, connect, status: !ready ? "checking" : identity ? "connected" : wallets.length ? "disconnected" : "missing",
    refresh: () => walletClient.wallet.whenReady(),
    disconnect: async () => {setDemo(null); await walletClient.wallet.disconnect();},
    useDemoIdentity(address=demoWallet) {const value = {address,network:"DEVNET",source:"demo" as const};setDemo(value);return value;}
  };
}
