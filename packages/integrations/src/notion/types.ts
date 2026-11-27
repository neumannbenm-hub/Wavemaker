import type { BaseAdapter } from "../types";

/** A Notion page reduced to what the importer needs. */
export type NotionItem =
  | { type: "text"; text: string; heading?: boolean }
  | { type: "table"; rows: string[][]; headerRow: boolean }
  | { type: "child_page"; id: string; title: string };

export interface NotionDoc {
  id: string;
  title: string;
  items: NotionItem[];
}

/**
 * Notion adapter: READ ONLY. The import copies Notion into the app once;
 * the app never writes to Notion.
 */
export interface NotionAdapter extends BaseAdapter {
  getDoc(pageId: string): Promise<NotionDoc>;
}
