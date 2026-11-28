import store from "../server/data/store.cjs";
import capsules from "../server/services/capsules.cjs";
import {operatorAnchor} from "../server/services/chain.ts";
import {isAddress} from "@solana/kit";
const draft = store.findCapsule(process.argv[2]);
if (!draft || draft.txHash || !isAddress(draft.owner)) throw new Error("Supply an unsigned draft id with a contributor public key");
const sig = await operatorAnchor(draft);
console.log(capsules.publish(draft,sig).chainAnchor.explorerUrl);
