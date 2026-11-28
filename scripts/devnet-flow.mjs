import {readFileSync} from "node:fs";
import {homedir} from "node:os";
import {join} from "node:path";
import {address,lamports} from "@solana/kit";
import {getTransferSolInstruction} from "@solana-program/system";
import {getRegisterCapsuleInstructionAsync} from "../client/gen/src/generated/index.ts";
import {terms} from "../client/registry.ts";
import {signerClient} from "../server/services/chain.ts";

const base=process.env.CONSTELLA_API_BASE || "http://127.0.0.1:8797";
async function api(path,body,token) {
  const response=await fetch(base+path,{method:body?"POST":"GET",headers:{"Content-Type":"application/json",...(token?{Authorization:"Bearer "+token}:{})},body:body?JSON.stringify(body):undefined});
  const value=await response.json();
  if(!response.ok) throw new Error(path+" "+response.status+" "+(value.error?.message || ""));
  return value;
}
if ((await api("/api/contracts/registry")).status!=="deployed") throw new Error("Devnet deployment and initialized Config required");
const owner=await signerClient(process.env.OPERATOR_KEYPAIR_PATH || "keys/operator.json");
const buyer=await signerClient(join(homedir(),".config","solana","id.json"));
const {analysis}=await api("/api/uploads/analyze",{fileName:"DEMO-wellness.csv",csvText:readFileSync("examples/analyze-in-site/01-wellness-clean.csv","utf8")});
const {capsule}=await api("/api/capsules",{analysis,wallet:owner.identity.address});
const register=await getRegisterCapsuleInstructionAsync({...await terms(capsule),owner:owner.identity});
const registration=(await owner.sendTransaction([register])).context.signature;
const link=sig=>"https://explorer.solana.com/tx/"+sig+"?cluster=devnet";
console.log("Contributor registration",link(registration));
await api("/api/capsules/confirm",{id:capsule.id,signature:registration});
const resource="/api/insights/"+capsule.id+"/report";
if((await fetch(base+resource)).status!==402) throw new Error("Expected locked report");
const {paymentIntent:order}=await api("/api/payments/x402/intent",{capsuleId:capsule.id,buyer:buyer.identity.address});
if(order.receiver!==process.env.TREASURY_ADDRESS || order.receiver===buyer.identity.address || Number(order.amount)>0.12) throw new Error("Unexpected order treasury or price");
const pay=getTransferSolInstruction({source:buyer.identity,destination:address(order.receiver),amount:lamports(BigInt(order.amount.replace(".","")))});
const memo={programAddress:address("MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr"),data:new TextEncoder().encode(order.memo)};
const payment=(await buyer.sendTransaction([pay,memo])).context.signature;
console.log("Buyer payment",link(payment));
const {paymentState}=await api("/api/payments/x402/verify",{capsuleId:capsule.id,buyer:buyer.identity.address,paymentIntentId:order.id,txHash:payment});
const {report}=await api(resource,null,order.id);
if(report.accessTxHash!==payment || report.accessBuyer!==buyer.identity.address || report.rawData!=="not_disclosed") throw new Error("Invalid report receipt");
console.log("Licensed report confirmed",capsule.id);
if(paymentState.grantSignature) console.log("Access and payout",link(paymentState.grantSignature));
