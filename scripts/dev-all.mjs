import {build,preview} from "vite";
import {startServer} from "../server/index.cjs";
const options = {configLoader:"native",base:"/",build:{outDir:".local/web",emptyOutDir:true}};
await build(options);
const web = await preview({...options,preview:{host:"127.0.0.1",port:5183,strictPort:true}});
const api = startServer();
web.printUrls();
for (const signal of ["SIGINT","SIGTERM"]) process.once(signal,()=>{web.httpServer.close();api.close();});
