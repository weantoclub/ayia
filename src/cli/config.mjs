/**
 * Flat YAML subset loader for config/cli.yaml.
 *
 * Only `key: value` mappings, `#` comments, and optional surrounding quotes
 * are supported. This keeps the CLI dependency-free while still allowing CI to
 * override defaults through a checked-in configuration file.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

export const CLI_CONFIG_VERSION = '5.0.0';
export const DEFAULT_CONFIG_PATH = 'config/cli.yaml';

