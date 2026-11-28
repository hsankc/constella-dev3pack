import { useEffect, useState } from "react";
import { fetchNativeSolBalance, type WalletBalanceState, type WalletIdentity } from "../solana";

export function useWalletBalance(identity: WalletIdentity | null) {
  const [balance, setBalance] = useState<WalletBalanceState>({
    status: "idle",
    solBalance: null,
    detail: "Connect an identity to load native SOL balance.",
  });

  useEffect(() => {
    let active = true;

    if (!identity) {
      setBalance({
        status: "idle",
        solBalance: null,
        detail: "Connect an identity to load native SOL balance.",
      });
      return;
    }

    setBalance({
      status: "loading",
      solBalance: null,
      detail: "Loading native SOL balance from Solana RPC.",
    });

    void fetchNativeSolBalance(identity).then((nextBalance) => {
      if (active) setBalance(nextBalance);
    });

    return () => {
      active = false;
    };
  }, [identity]);

  return balance;
}

