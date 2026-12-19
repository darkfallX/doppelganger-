import { register } from "tsx/esm/api";

register();
await import("./fuzzWorker.ts");
