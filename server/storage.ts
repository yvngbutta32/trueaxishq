import { createHmac, timingSafeEqual } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";

const DEFAULT_URL_TTL_SECONDS = 10 * 365 * 24 * 60 * 60;
const STORAGE_ROOT = path.resolve(process.env.STORAGE_DIR?.trim() || path.join(process.cwd(), "data", "storage"));

export function normalizeKey(relKey: string): string {
  const key = relKey.replace(/\\/g, "/").replace(/^\/+/, "");
  if (
    !key ||
    key.length > 512 ||
    key.includes("..") ||
    key.startsWith("/") ||
    key.endsWith("/") ||
    key.split("/").some(segment => !segment || segment === ".") ||
    !/^[A-Za-z0-9][A-Za-z0-9._/-]*$/.test(key)
  ) {
    throw new Error("Invalid storage key");
  }
  return key;
}

function storageSecret(): string {
  const secret = process.env.STORAGE_SIGNING_SECRET?.trim() || process.env.JWT_SECRET?.trim();
  if (!secret) throw new Error("Storage signing secret missing: set JWT_SECRET or STORAGE_SIGNING_SECRET");
  return secret;
}

function signatureFor(key: string, expires: number): string {
  return createHmac("sha256", storageSecret()).update(`${key}:${expires}`).digest("hex");
}

function signedUrl(key: string): string {
  const expires = Math.floor(Date.now() / 1000) + Number(process.env.STORAGE_URL_TTL_SECONDS || DEFAULT_URL_TTL_SECONDS);
  return `/api/storage/${key}?expires=${expires}&signature=${signatureFor(key, expires)}`;
}

export function verifyStorageSignature(relKey: string, expiresValue: string, signature: string): string {
  const key = normalizeKey(relKey);
  const expires = Number(expiresValue);
  if (!Number.isSafeInteger(expires) || expires < Math.floor(Date.now() / 1000)) {
    throw new Error("Storage URL expired");
  }
  const expected = signatureFor(key, expires);
  const supplied = Buffer.from(signature, "hex");
  const expectedBuffer = Buffer.from(expected, "hex");
  if (supplied.length !== expectedBuffer.length || !timingSafeEqual(supplied, expectedBuffer)) {
    throw new Error("Invalid storage signature");
  }
  return key;
}

export function storageFilePath(relKey: string): string {
  const key = normalizeKey(relKey);
  const filePath = path.resolve(STORAGE_ROOT, key);
  if (filePath !== STORAGE_ROOT && !filePath.startsWith(`${STORAGE_ROOT}${path.sep}`)) {
    throw new Error("Invalid storage key");
  }
  return filePath;
}

export async function storagePut(
  relKey: string,
  data: Buffer | Uint8Array | string,
  _contentType = "application/octet-stream"
): Promise<{ key: string; url: string }> {
  const key = normalizeKey(relKey);
  const filePath = storageFilePath(key);
  await mkdir(path.dirname(filePath), { recursive: true, mode: 0o750 });
  await writeFile(filePath, data);
  return { key, url: signedUrl(key) };
}

export async function storageGet(relKey: string): Promise<{ key: string; url: string }> {
  const key = normalizeKey(relKey);
  return { key, url: signedUrl(key) };
}

export async function readStoredFile(relKey: string): Promise<Buffer> {
  return readFile(storageFilePath(relKey));
}
