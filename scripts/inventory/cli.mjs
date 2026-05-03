#!/usr/bin/env node
/**
 * Inventory CLI for the legacy 2026 Markdown corpus.
 *
 *   node scripts/inventory/cli.mjs scan    # regenerate manifest + inventory report
 *   node scripts/inventory/cli.mjs check   # verify working tree against manifest
 *   node scripts/inventory/cli.mjs summary # print one-line baseline summary
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildManifest, checkManifest, INVENTORY_SCHEMA_VERSION, renderInventoryMarkdown, scanRepository } from './core.mjs';

const SCRIPT_DIR = dirname(fileURLToPath(import.meta.url));
export const REPO_ROOT = resolve(SCRIPT_DIR, '../..');
export const MANIFEST_PATH = resolve(REPO_ROOT, 'config/content-manifest.json');
