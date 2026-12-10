// @ts-check
import { mkdirSync } from "node:fs";
import { resolve } from "node:path";

export const CACHE_ROOT = resolve(process.cwd(), "node_modules/.cache/lmnop");
export const FRAGMENTS_DIR = resolve(CACHE_ROOT, "fragments");
export const BUNDLE_DIR = resolve(CACHE_ROOT, "bundle");

export function ensureFragmentsDir() {
  mkdirSync(FRAGMENTS_DIR, { recursive: true });
  return FRAGMENTS_DIR;
}

export function ensureBundleDir() {
  mkdirSync(BUNDLE_DIR, { recursive: true });
  return BUNDLE_DIR;
}
