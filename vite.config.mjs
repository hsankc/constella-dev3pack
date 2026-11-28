import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
export default defineConfig(({command}) => ({ base: command === "build" ? "/constella-dev3pack/" : "/", server: {host:"127.0.0.1",port:5183,strictPort:true}, preview: {port:4183}, plugins: [react()] }));
