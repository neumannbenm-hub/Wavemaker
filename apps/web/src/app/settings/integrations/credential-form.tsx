"use client";
import { useActionState, useState } from "react";
import { Button, Input, Select } from "@/components/ui";
import { saveCredential, type CredentialState } from "../actions";

/** Write-only: the saved value is never sent back to the browser. */
export function CredentialForm({ connectionId, system, hasCredential }: { connectionId: string; system?: string; hasCredential: boolean }) {
  const [state, action, pending] = useActionState<CredentialState, FormData>(saveCredential, { status: "idle" });
  const [kind, setKind] = useState("api_key");
  if (system === "mews") {
    // Mews needs two tokens and the right address; saved together, encrypted, as one credential.
    return (
      <form action={action} className="space-y-2" autoComplete="off" data-testid="mews-credential-form">
        <input type="hidden" name="id" value={connectionId} />
        <input type="hidden" name="kind" value="mews_tokens" />
        <Input name="clientToken" type="password" aria-label="Mews client token" placeholder={hasCredential ? "New client token" : "Client token (from Mews)"} autoComplete="new-password" required />
        <Input name="accessToken" type="password" aria-label="Mews access token" placeholder={hasCredential ? "New access token" : "Access token (from the hotel's Mews admin)"} autoComplete="new-password" required />
        <Select name="environment" defaultValue="production" aria-label="Mews environment">
          <option value="production">Live hotel (production)</option>
          <option value="demo">Mews demo (for testing)</option>
        </Select>
        <Button type="submit" disabled={pending} variant="secondary">{hasCredential ? "Replace" : "Save"}</Button>
        {state.status === "saved" ? <p className="text-sm font-semibold text-good">Saved and encrypted.</p> : null}
        {state.status === "error" ? <p className="text-sm text-danger">{state.message}</p> : null}
      </form>
    );
  }
  if (system === "cloudbeds") {
    // One Cloudbeds API key (it starts with "cbat_"); an organization key covers several properties.
    return (
      <form action={action} className="space-y-2" autoComplete="off" data-testid="cloudbeds-credential-form">
        <input type="hidden" name="id" value={connectionId} />
        <input type="hidden" name="kind" value="api_key" />
        <Input name="secret" type="password" aria-label="Cloudbeds API key" placeholder={hasCredential ? "New API key" : "API key (starts with cbat_)"} autoComplete="new-password" required />
        <p className="text-xs text-muted">Create it in Cloudbeds: Account → Apps &amp; Marketplace → API Credentials. Tick &quot;Enable for entire organization&quot; to cover all your properties, and allow read:hotel, read:room, read:reservation and read:housekeeping.</p>
        <Button type="submit" disabled={pending} variant="secondary">{hasCredential ? "Replace" : "Save"}</Button>
        {state.status === "saved" ? <p className="text-sm font-semibold text-good">Saved and encrypted.</p> : null}
        {state.status === "error" ? <p className="text-sm text-danger">{state.message}</p> : null}
      </form>
    );
  }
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
      {state.status === "saved" ? <p className="text-sm font-semibold text-good">Saved and encrypted.</p> : null}
      {state.status === "error" ? <p className="text-sm text-danger">{state.message}</p> : null}
    </form>
  );
}
