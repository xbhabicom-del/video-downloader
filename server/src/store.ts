import {
  existsSync,
  mkdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { dirname, join } from "node:path";
import { DATA_DIR } from "./config";

// Local file store replacing the hosted blob store. Keys are the
// same logical keys the app already uses (thumbnails/<id>.jpg,
// downloads/<videoDbId>/<id>.<ext>, extension/....zip) and are
// served back over HTTP at /files/<key>.
const FILES_DIR = join(DATA_DIR, "files");

function filePath(key: string): string {
  const safe = key
    .split("/")
    .filter((p) => p !== "" && p !== "." && p !== "..")
    .join("/");
  return join(FILES_DIR, safe);
}

export const blobStore = {
  async put(
    key: string,
    data: Uint8Array | ArrayBuffer,
    _opts?: { contentType?: string },
  ): Promise<void> {
    const p = filePath(key);
    mkdirSync(dirname(p), { recursive: true });
    writeFileSync(p, data instanceof ArrayBuffer ? new Uint8Array(data) : data);
  },
  async head(key: string): Promise<{ size: number } | null> {
    const p = filePath(key);
    if (!existsSync(p)) return null;
    return { size: statSync(p).size };
  },
  async getUrl(key: string): Promise<string> {
    return `/files/${key}`;
  },
  async delete(key: string): Promise<void> {
    rmSync(filePath(key), { force: true });
  },
  // Local-only helpers for the HTTP layer.
  filePath,
  readFile(key: string): Buffer | null {
    const p = filePath(key);
    if (!existsSync(p)) return null;
    return readFileSync(p);
  },
};

export type BlobStore = typeof blobStore;
