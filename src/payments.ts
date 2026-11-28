import {address, lamports} from "@solana/kit";
import {getTransferSolInstruction} from "@solana-program/system";
import {walletClient} from "./solana";
import type {PaymentIntent} from "./types";

export async function sendPayment(intent: PaymentIntent, buyer: string) {
  const signer = walletClient.identity;
  if (signer.address !== buyer || intent.buyer !== buyer || intent.network !== "devnet") throw new Error("Wallet or network changed.");
  const [whole, fraction=""] = intent.amount.split(".");
  const amount = lamports(BigInt(whole)*1000000000n + BigInt(fraction.padEnd(9,"0")));
  const transfer = getTransferSolInstruction({source:signer, destination:address(intent.receiver), amount});
  const memo = {programAddress:address("MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr"),data:new TextEncoder().encode(intent.memo)};
  const result = await walletClient.sendTransaction([transfer,memo]);
  return {hash:result.context.signature};
}
