import {getProgramDerivedAddress} from "@solana/kit";
import {CONSTELLA_PROGRAM_ADDRESS} from "./gen/src/generated/programs/constella.ts";
type CapsuleTerms = {id:string; metadataHash:string; licenseHash:string; commitment:string; price:number};
function digest(value: string) {
  const hex = value.split("_0x").pop();
  if (!hex || !/^[0-9a-f]{64}$/.test(hex)) throw new Error("Invalid capsule digest");
  return Uint8Array.from(hex.match(/../g)!, v=>parseInt(v,16));
}
export async function terms(c: CapsuleTerms) {
  const id = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(c.id)));
  const [capsule] = await getProgramDerivedAddress({programAddress:CONSTELLA_PROGRAM_ADDRESS,seeds:["capsule",id]});
  const price = Math.round(c.price*1e9);
  if (!Number.isSafeInteger(price) || price <= 0) throw new Error("Invalid lamport price");
  return {capsule,listing:{id,metadataHash:digest(c.metadataHash),licenseHash:digest(c.licenseHash),commitment:digest(c.commitment),price:BigInt(price)}};
}
