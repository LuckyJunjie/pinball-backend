import { handleRequest } from "./app.ts";
import { MemoryStore } from "./services/memory_store.ts";
import { DEFAULT_APP_CONFIG } from "./services/store.ts";

const store = new MemoryStore();
const ctx = { store, config: DEFAULT_APP_CONFIG };

const port = Number(Deno.env.get("PORT") ?? "8787");
console.log(`Pinball Backend dev server listening on http://127.0.0.1:${port}`);

Deno.serve({ port, hostname: "127.0.0.1" }, (request) => handleRequest(ctx, request));
