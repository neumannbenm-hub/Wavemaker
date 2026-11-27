import { describe, expect, it } from "vitest";
import { findOwnerRezWrites } from "./ownerrez-write-detector.mjs";

describe("OwnerRez write detector (CI guard + Claude hook)", () => {
  it("flags write verbs in OwnerRez code", () => {
    expect(findOwnerRezWrites("packages/integrations/src/ownerrez/x.ts", 'fetch(u, { method: "POST" })')).toHaveLength(1);
    expect(findOwnerRezWrites("packages/integrations/src/ownerrez/x.ts", "client.put(url, body)")).toHaveLength(1);
    expect(findOwnerRezWrites("packages/integrations/src/ownerrez/x.ts", "fetch(u, { method: verb })")).toHaveLength(1);
  });
  it("flags OwnerRez writes anywhere in the repo", () => {
    expect(findOwnerRezWrites("apps/worker/src/sync.ts", 'await fetch(ownerrezUrl, { method: "DELETE" })')).toHaveLength(1);
  });
  it("flags OwnerRez webhook creation", () => {
    expect(findOwnerRezWrites("apps/worker/src/x.ts", "await createWebhook(ownerrez, url)")).toHaveLength(1);
  });
  it("allows GET", () => {
    expect(findOwnerRezWrites("packages/integrations/src/ownerrez/x.ts", 'fetch(u, { method: "GET" })')).toHaveLength(0);
  });
});
