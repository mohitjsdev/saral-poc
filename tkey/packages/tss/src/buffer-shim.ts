import { Buffer } from "buffer";

if (typeof globalThis !== "undefined") {
  const g = globalThis as Record<string, unknown>;
  if (typeof g.Buffer === "undefined") g.Buffer = Buffer;
  if (typeof g.global === "undefined") g.global = globalThis;
}

export { Buffer };

