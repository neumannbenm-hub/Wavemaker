/**
 * Notion API mode (read only). Uses GET /v1/pages and GET /v1/blocks/children.
 * Runs only in the worker; the token is decrypted there and never logged.
 */
import { HttpError, RateLimiter, retryAfterMs, withRetry } from "../http";
import type { AdapterCapabilities, HealthResult } from "../types";
import type { NotionAdapter, NotionDoc, NotionItem } from "./types";

const API = "https://api.notion.com/v1/";
const NOTION_VERSION = "2022-06-28";

interface RichText { plain_text: string; href: string | null }
interface Block {
  id: string;
  type: string;
  has_children: boolean;
  [key: string]: unknown;
}

function richToText(rt: RichText[] | undefined): string {
  return (rt ?? []).map((r) => (r.href && r.href !== r.plain_text ? `[${r.plain_text}](${r.href})` : r.plain_text)).join("");
}

export function createNotionApiAdapter(opts: { token: string; fetchImpl?: typeof fetch; limiter?: RateLimiter }): NotionAdapter {
  const doFetch = opts.fetchImpl ?? fetch;
  // Notion allows about 3 requests per second per integration.
  const limiter = opts.limiter ?? new RateLimiter(3, 1000);

  async function get<T>(path: string): Promise<T> {
    return withRetry(async () => {
      await limiter.take();
      const res = await doFetch(new URL(path, API), {
        method: "GET",
        headers: { Authorization: `Bearer ${opts.token}`, "Notion-Version": NOTION_VERSION, Accept: "application/json" },
      });
      if (!res.ok) throw new HttpError(res.status, `Notion GET ${path} failed (${res.status})`, retryAfterMs(res.headers.get("retry-after")));
      return (await res.json()) as T;
    });
  }

  async function children(blockId: string): Promise<Block[]> {
    const out: Block[] = [];
    let cursor: string | undefined;
    do {
      const page = await get<{ results: Block[]; has_more: boolean; next_cursor: string | null }>(
        `blocks/${blockId}/children?page_size=100${cursor ? `&start_cursor=${cursor}` : ""}`,
      );
      out.push(...page.results);
      cursor = page.has_more ? (page.next_cursor ?? undefined) : undefined;
    } while (cursor);
    return out;
  }

  async function toItems(blocks: Block[]): Promise<NotionItem[]> {
    const items: NotionItem[] = [];
    for (const b of blocks) {
      const body = b[b.type] as { rich_text?: RichText[]; title?: string; has_column_header?: boolean; cells?: RichText[][] } | undefined;
      switch (b.type) {
        case "child_page":
          items.push({ type: "child_page", id: b.id, title: body?.title ?? "" });
          break;
        case "table": {
          const rows = (await children(b.id)).map((r) => ((r.table_row as { cells: RichText[][] }).cells ?? []).map(richToText));
          items.push({ type: "table", rows, headerRow: Boolean(body?.has_column_header) });
          break;
        }
        case "heading_1":
        case "heading_2":
        case "heading_3":
          items.push({ type: "text", text: richToText(body?.rich_text), heading: true });
          break;
        case "paragraph":
        case "bulleted_list_item":
        case "numbered_list_item":
        case "to_do":
        case "toggle":
        case "callout":
        case "quote": {
          const text = richToText(body?.rich_text);
          if (text.trim()) items.push({ type: "text", text });
          if (b.has_children) items.push(...(await toItems(await children(b.id))));
          break;
        }
        case "column_list":
        case "column":
        case "synced_block":
          if (b.has_children) items.push(...(await toItems(await children(b.id))));
          break;
        default:
          break; // images, dividers, embeds, databases: not imported
      }
    }
    return items;
  }

  return {
    async getDoc(pageId: string): Promise<NotionDoc> {
      const page = await get<{ id: string; properties: Record<string, { type: string; title?: RichText[] }> }>(`pages/${pageId}`);
      const titleProp = Object.values(page.properties).find((p) => p.type === "title");
      return { id: page.id, title: richToText(titleProp?.title), items: await toItems(await children(pageId)) };
    },
    async healthCheck(): Promise<HealthResult> {
      try {
        await get("users/me");
        return { status: "healthy", checkedAt: new Date().toISOString() };
      } catch (e) {
        const status = e instanceof HttpError && (e.status === 401 || e.status === 403) ? "needs_login" : "failing";
        return { status, message: e instanceof Error ? e.message : "error", checkedAt: new Date().toISOString() };
      }
    },
    capabilities(): AdapterCapabilities {
      return { mode: "api", reads: ["getDoc"], writes: [] };
    },
  };
}
