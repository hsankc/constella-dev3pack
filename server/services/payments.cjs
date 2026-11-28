const {randomUUID,randomBytes} = require("node:crypto");
const {isAddress, isSignature} = require("@solana/kit");
const {solana} = require("../config.cjs");
const {findCapsule,updateCapsule,addAuditEvent} = require("../data/store.cjs");
const db = require("../data/database.cjs");
const pending = new Set();
const memoProgram = "MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr";
const reject = message => ({kind:"bad-request",message});

async function createX402PaymentIntent({capsuleId,buyer, resumeId}) {
  const c = findCapsule(capsuleId);
  if (!c) return {kind:"missing"};
  if (!c.txHash || c.status==="draft") return reject("Register the capsule on devnet first.");
  if (typeof buyer !== "string" || !isAddress(buyer) || !isAddress(solana.vaultReceiver) || buyer===solana.vaultReceiver || buyer===c.owner) return reject("Buyer and treasury must be distinct valid wallets.");
  const old = db.prepare("SELECT * FROM orders WHERE capsule=? AND buyer=?").get(c.id,buyer);
  if (old) {
    if (resumeId === old.id) return {kind:"ok",paymentIntent:JSON.parse(old.intent)};
    if (old.signature || JSON.parse(old.intent).expiresAt > new Date().toISOString()) return reject("An order already exists for this buyer.");
    db.prepare("DELETE FROM orders WHERE id=?").run(old.id);
  }
  const chain = await import("./chain.ts");
  await chain.checkSale(c,buyer);
  const id = randomBytes(32).toString("hex");
  const memo = "constella:"+randomUUID();
  const intent = {id,memo,capsuleId,buyer,amount:c.price.toFixed(9),asset:"SOL",assetType:"native",network:"devnet",receiver:solana.vaultReceiver,issuedAt:new Date().toISOString(),expiresAt:new Date(Date.now()+15*60000).toISOString(),settlement:"system-transfer",x402Resource:`/api/insights/${c.id}/report`};
  db.prepare("INSERT INTO orders(id,memo,capsule,buyer,intent) VALUES(?,?,?,?,?)").run(id,memo,c.id,buyer,JSON.stringify(intent));
  return {kind:"ok",paymentIntent:intent};
}
function matchesPayment(tx,intent,amount) {
  if (!tx?.meta || tx.meta.err || !tx.blockTime) return false;
  const at=Number(tx.blockTime)*1000;
  if (at<Date.parse(intent.issuedAt)-1000 || at>Date.parse(intent.expiresAt)) return false;
  const {accountKeys,instructions} = tx.transaction.message;
  const memos = instructions.filter(ix=>ix.programId===memoProgram);
  return memos.length===1 && memos[0].parsed===intent.memo &&
    accountKeys.some(k=>k.signer && k.pubkey===intent.buyer) &&
    instructions.some(ix=>ix.programId==="11111111111111111111111111111111" &&
      ix.parsed?.type==="transfer" && ix.parsed.info.source===intent.buyer &&
      ix.parsed.info.destination===intent.receiver && BigInt(ix.parsed.info.lamports)===amount);
}
async function verifyX402Payment({capsuleId,buyer,paymentIntentId,txHash}) {
  const row = db.prepare("SELECT * FROM orders WHERE id=?").get(paymentIntentId || "");
  if (!row || row.buyer!==buyer || row.capsule!==capsuleId || !isSignature(txHash || "")) return reject("Invalid order or payment signature.");
  if (row.signature && row.signature!==txHash) return reject("Order already bound to another transaction.");
  if (row.receipt) return JSON.parse(row.receipt);
  if (pending.has(row.id)) return reject("Verification in progress.");
  pending.add(row.id);
  try {
    const intent = JSON.parse(row.intent);
    const c = findCapsule(capsuleId);
    const amount = BigInt(intent.amount.replace(".",""));
    const chain = await import("./chain.ts");
    await chain.requireDevnet();
    const tx = await chain.rpc.getTransaction(txHash,{encoding:"jsonParsed",commitment:"confirmed",maxSupportedTransactionVersion:1}).send();
    if (!matchesPayment(tx,intent,amount)) return reject("No confirmed matching transfer and order memo within the payment window.");
    db.prepare("UPDATE orders SET signature=? WHERE id=?").run(txHash,row.id);
    const grantSignature = await chain.grant(c,buyer,txHash,amount);
    const paymentState = {status:"paid",buyerAccess:true,accessTxHash:txHash,grantSignature,accessBuyer:buyer,paymentAsset:"SOL",paymentAmount:intent.amount,paymentReceiver:intent.receiver,paymentMemo:intent.memo,paymentNetwork:"devnet",paymentSettlementMode:"solana-devnet-payment",paymentVerifiedAt:new Date().toISOString()};
    const receipt = {kind:"ok",paymentIntent:intent,paymentState,verification:{verified:true,txHash,settlementMode:paymentState.paymentSettlementMode}};
    updateCapsule(capsuleId,paymentState);
    db.prepare("UPDATE orders SET receipt=? WHERE id=?").run(JSON.stringify(receipt),row.id);
    addAuditEvent({agent:"Payment Agent",action:"Devnet payment verified",status:"executed",detail:capsuleId,time:paymentState.paymentVerifiedAt});
    return receipt;
  } finally {pending.delete(row.id);}
}
function licensedReceipt(capsuleId,authorization="") {
  const token = authorization.startsWith("Bearer ") ? authorization.slice(7) : "";
  const row = db.prepare("SELECT receipt FROM orders WHERE id=? AND capsule=?").get(token,capsuleId);
  return row?.receipt ? JSON.parse(row.receipt).paymentState : null;
}
module.exports={createX402PaymentIntent,verifyX402Payment,licensedReceipt,matchesPayment};
