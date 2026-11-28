import { startServer } from "../server/index.cjs";
import { createServer } from "vite";
const api = startServer();
const web = await createServer({server:{host:"127.0.0.1"}});
try { await web.listen(); web.printUrls(); }
catch (error) {api.close(); throw error;}
for (const signal of ["SIGINT","SIGTERM"]) process.once(signal,async () => {await web.close();api.close();});
