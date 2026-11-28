import "./rpc-retry.ts";
import {readFileSync} from "node:fs";
import {address, createClient, createKeyPairSignerFromBytes, createSolanaRpc, getBase58Encoder, signature, type Instruction} from "@solana/kit";
import {solanaRpc} from "@solana/kit-plugin-rpc";
import {CONSTELLA_PROGRAM_ADDRESS, fetchMaybeCapsule, fetchMaybeConfig,findConfigPda, fetchMaybeAccessGrant, findAccessPda, getGrantAccessInstructionAsync, getAnchorCapsuleInstructionAsync, getRegisterCapsuleInstructionDataEncoder} from "../../client/gen/src/generated/index.ts";
import {terms} from "../../client/registry.ts";
import config from "../config.cjs";
export const rpc = createSolanaRpc(config.solana.rpcUrl);
export async function requireDevnet() {
  if (await rpc.getGenesisHash().send() !== "EtWTRABZaYq6iMfeYKouRu166VU2xqa1wcaWoxPkrZBG") throw new Error("Expected Solana devnet");
}
export async function signerClient(path:string) {
  await requireDevnet();
  const signer = await createKeyPairSignerFromBytes(Uint8Array.from(JSON.parse(readFileSync(path,"utf8"))));
  return createClient().use(() => ({payer:signer,identity:signer})).use(solanaRpc({rpcUrl:config.solana.rpcUrl,transactionConfig:{version:0}}));
}
type Capsule = Parameters<typeof terms>[0] & {owner:string};
export async function confirmRegistration(c:Capsule, sig:string) {
  await requireDevnet();
  const {capsule,listing} = await terms(c);
  const tx = await rpc.getTransaction(signature(sig),{encoding:"jsonParsed",commitment:"confirmed",maxSupportedTransactionVersion:1}).send();
  if (!tx?.meta || tx.meta.err || !tx.transaction.message.accountKeys.some(k=>k.signer && k.pubkey===c.owner)) throw new Error("Contributor signature not confirmed");
  const encoded = getRegisterCapsuleInstructionDataEncoder().encode({listing});
  const matched = tx.transaction.message.instructions.some(ix => ix.programId === CONSTELLA_PROGRAM_ADDRESS && "accounts" in ix && ix.accounts[0]===c.owner && ix.accounts[2]===capsule && Buffer.from(getBase58Encoder().encode(ix.data)).equals(Buffer.from(encoded)));
  if (!matched) throw new Error("Transaction differs from the requested registration");
  const account = await fetchMaybeCapsule(rpc,capsule,{commitment:"confirmed"});
  if (!account.exists || account.programAddress!==CONSTELLA_PROGRAM_ADDRESS || !account.data.active || account.data.owner!==c.owner) throw new Error("Capsule unavailable");
}
export async function operatorAnchor(c: Capsule) {
  const client = await signerClient(process.env.OPERATOR_KEYPAIR_PATH || "keys/operator.json");
  const ix = await getAnchorCapsuleInstructionAsync({...await terms(c),owner:address(c.owner),operator:client.identity});
  return (await client.sendTransaction([ix])).context.signature;
}
export async function checkSale(c:Capsule,buyerKey:string) {
  const client = await signerClient(process.env.OPERATOR_KEYPAIR_PATH || "keys/operator.json");
  const opts = {commitment:"confirmed"} as const;
  const {capsule,listing} = await terms(c);
  const [configPda] = await findConfigPda();
  const [access] = await findAccessPda({capsule,buyer:address(buyerKey)});
  const [conf,record,existing] = await Promise.all([fetchMaybeConfig(rpc,configPda,opts),fetchMaybeCapsule(rpc,capsule,opts),fetchMaybeAccessGrant(rpc,access,opts)]);
  if (!conf.exists || conf.programAddress!==CONSTELLA_PROGRAM_ADDRESS || conf.data.operator!==client.identity.address) throw new Error("Registry operator unavailable");
  if (!record.exists || record.programAddress!==CONSTELLA_PROGRAM_ADDRESS || !record.data.active || record.data.listing.price!==listing.price || existing.exists) throw new Error("Capsule is unavailable for this purchase");
}
export async function grant(c:Capsule, buyerKey:string, sig:string, paid:bigint) {
  const client = await signerClient(process.env.OPERATOR_KEYPAIR_PATH || "keys/operator.json");
  const {capsule} = await terms(c);
  const buyer = address(buyerKey);
  const [access] = await findAccessPda({capsule,buyer});
  const previous = await fetchMaybeAccessGrant(rpc,access,{commitment:"confirmed"});
  const payment = getBase58Encoder().encode(signature(sig));
  if (previous.exists) {
    if (previous.programAddress!==CONSTELLA_PROGRAM_ADDRESS || previous.data.paid!==paid || !Buffer.from(previous.data.payment).equals(Buffer.from(payment))) throw new Error("Existing grant belongs to a different payment");
    return;
  }
  const ix:Instruction = await getGrantAccessInstructionAsync({operator:client.identity,capsule,buyer,payment,paid});
  return (await client.sendTransaction([ix])).context.signature;
}
