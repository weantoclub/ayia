/**
 * Repository inventory core for the legacy 2026 Markdown corpus.
 *
 * All functions are pure with respect to the filesystem except analyzeFile /
 * scanRepository, which only read. CLI/IO concerns live in cli.mjs.
 */
import { createHash } from 'node:crypto';
import * as defaultFs from 'node:fs';

export const BASELINE_VERSION = '0.1.0';
export const MILESTONE = 'M1';
export const LEGACY_YEAR = '2026';
export const INVENTORY_SCHEMA_VERSION = '1.0.0';

const UTF8_DECODER = new TextDecoder('utf-8', { fatal: true });
const FULLWIDTH_COLON = '：';
const ASCII_COLON = ':';

export const MARKERS = Object.freeze({
  promoHeader: '✅ 信誉平台：',
  digestHeader: 'AI Builders Digest',
  headline: '原标题：',
});

