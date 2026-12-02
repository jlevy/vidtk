/** Types for `asset-server.mjs`; see its comment. */

export interface AssetServer {
  /** `http://127.0.0.1:<port>`, with no trailing slash. */
  base: string;
  /** Serve `html` at `path`. */
  page(path: string, html: string): void;
  /** Every request served, as `METHOD path status`. */
  log: string[];
  close(): Promise<void>;
}

export function startAssetServer(dir: string): Promise<AssetServer>;
