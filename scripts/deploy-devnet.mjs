import {execFileSync} from "node:child_process";
import {readFileSync,writeFileSync,existsSync,mkdirSync,statSync} from "node:fs";
import {homedir} from "node:os";
import {join} from "node:path";
import {address,createKeyPairSignerFromBytes,getAddressEncoder,getProgramDerivedAddress,lamports,signature} from "@solana/kit";
import {getTransferSolInstruction} from "@solana-program/system";
import {CONSTELLA_PROGRAM_ADDRESS as program,findConfigPda,fetchMaybeConfig,getInitializeInstructionAsync} from "../client/gen/src/generated/index.ts";
import {rpc,signerClient} from "../server/services/chain.ts";
const wallet = join(homedir(),".config","solana","id.json");
const authority = await signerClient(wallet);
if (authority.identity.address!=="BuiNfCgpr2LH4qhxGomdaEW5FYpPFUJhYdstkeWUfbb1") throw new Error("Unexpected deployment wallet");
const readSigner = async file => createKeyPairSignerFromBytes(Uint8Array.from(JSON.parse(readFileSync(file,"utf8"))));
const operator = await readSigner(process.env.OPERATOR_KEYPAIR_PATH || "keys/operator.json");
if ((await readSigner("keys/constella-keypair.json")).address!==program) throw new Error("Program key differs from the compiled IDL");
const so=statSync("target/deploy/constella.so").size;
const loader=address("BPFLoaderUpgradeab1e11111111111111111111111");
const [programData]=await getProgramDerivedAddress({programAddress:loader,seeds:[getAddressEncoder().encode(program)]});
const [config]=await findConfigPda();
const opts={commitment:"confirmed"};
const manifest="deployments/devnet.json";
const programInfo=(await rpc.getAccountInfo(program,{...opts,encoding:"base64"}).send()).value;
const prior=existsSync(manifest)?JSON.parse(readFileSync(manifest)):null;
const checkpoint=".local/deploy-signature";
mkdirSync(".local",{recursive:true});
let deploySignature=prior?.deploySignature || (existsSync(checkpoint)?readFileSync(checkpoint,"utf8").trim():null) || process.argv[2];
if(programInfo && (!programInfo.executable || programInfo.owner!==loader || !deploySignature)) throw new Error("Supply the existing deployment signature for verification.");
const balance=(await rpc.getBalance(authority.identity.address,opts).send()).value;
const opBalance=(await rpc.getBalance(operator.address,opts).send()).value;
const funding=opBalance===0n?200_000_000n:0n;
const rent=async size=>rpc.getMinimumBalanceForRentExemption(BigInt(size)).send();
const bufferRent=await rent(so+37);
const programRent=await rent(so+45);
const configRent=await rent(64);
const required=funding+configRent+(!programInfo?programRent+await rent(36)+5000n*BigInt(Math.ceil(so/900)+8):10000n);
console.log({bytes:so,balance,bufferRent,programRent,required,cluster:"devnet",payer:authority.identity.address,operator:operator.address});
if(balance<required) throw new Error("Additional lamports needed: "+(required-balance));
if(funding) {
  const tx=await authority.sendTransaction([getTransferSolInstruction({source:authority.identity,destination:operator.address,amount:lamports(funding)})]);
  console.log("Operator funding",tx.context.signature);
}
if(!programInfo) {
  execFileSync(process.execPath,["scripts/upload-buffer.ts"],{stdio:"inherit"});
  const result=JSON.parse(execFileSync("solana",["program","deploy","--buffer","keys/deploy-buffer.json","--program-id","keys/constella-keypair.json","--keypair",wallet,"--url",process.env.SOLANA_RPC_URL || "devnet","--use-rpc","--max-len",String(so),"--output","json"],{encoding:"utf8"}));
  deploySignature=signature(result.signature);
  writeFileSync(checkpoint,deploySignature);
}
const tx=await rpc.getTransaction(signature(deploySignature),{commitment:"confirmed",encoding:"jsonParsed",maxSupportedTransactionVersion:1}).send();
if(!tx?.meta || tx.meta.err || !tx.transaction.message.instructions.some(ix=>ix.programId===loader && ("accounts" in ix ? ix.accounts.includes(program) : Object.values(ix.parsed?.info || {}).includes(program)))) throw new Error("Deployment transaction not confirmed for this program.");
const image=(await rpc.getAccountInfo(programData,{...opts,encoding:"base64"}).send()).value;
if(!image || image.owner!==loader || !Buffer.from(image.data[0],"base64").subarray(45,45+so).equals(readFileSync("target/deploy/constella.so"))) throw new Error("Deployed program bytes differ.");
let state=await fetchMaybeConfig(rpc,config,opts);
let initSignature=prior?.initSignature;
if(!state.exists) {
  const ix=await getInitializeInstructionAsync({authority:authority.identity,program,programData,operator:operator.address});
  initSignature=(await authority.sendTransaction([ix])).context.signature;
  state=await fetchMaybeConfig(rpc,config,opts);
}
if(!state.exists || state.programAddress!==program || state.data.operator!==operator.address) throw new Error("Config operator mismatch");
mkdirSync("deployments",{recursive:true});
writeFileSync(manifest,JSON.stringify({cluster:"devnet",programId:program,deploySignature,configPda:config,operator:operator.address,initSignature},null,2)+"\n");
console.log("https://explorer.solana.com/tx/"+deploySignature+"?cluster=devnet");
