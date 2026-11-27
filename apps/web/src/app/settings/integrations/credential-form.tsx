"use client";
import { useActionState, useState } from "react";
import { Button, Input, Select } from "@/components/ui";
import { saveCredential, type CredentialState } from "../actions";

/** Write-only: the saved value is never sent back to the browser. */
export function CredentialForm({ connectionId, hasCredential }: { connectionId: string; hasCredential: boolean }) {
  const [state, action, pending] = useActionState<CredentialState, FormData>(saveCredential, { status: "idle" });
  const [kind, setKind] = useState("api_key");
  return (
    <form action={action} className="space-y-2" autoComplete="off">
      <input type="hidden" name="id" value={connectionId} />
      <Select name="kind" value={kind} onChange={(e) => setKind(e.target.value)} aria-label="Credential type">
        <option value="api_key">API key</option>
        <option value="oauth_token">OAuth token</option>
        <option value="mcp_token">MCP token</option>
        <option value="browser_login">Browser login</option>
      </Select>
      {kind === "browser_login" ? <Input name="username" placeholder="Login username" autoComplete="off" /> : null}
      <Input name="secret" type="password" placeholder={hasCredential ? "Enter a new value to replace" : "Paste the value"} autoComplete="new-password" required />
      <Button type="submit" disabled={pending} variant="secondary">{hasCredential ? "Replace" : "Save"}</Button>
      {state.status === "saved" ? <p className="text-sm text-green-700">Saved and encrypted.</p> : null}
      {state.status === "error" ? <p className="text-sm text-[var(--danger)]">{state.message}</p> : null}
    </form>
  );
}
