import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const repoRoot = process.cwd();
const read = (rel: string): string => readFileSync(resolve(repoRoot, rel), 'utf8');

const bloodBridge = read('src/renderer/bloodBridge.ts');
const tauriBridge = read('src/renderer/tauriBridge.ts');
const bloodRpc = read('blood/server/src/rpc.blood');
const tauriLib = read('src-tauri/src/lib.rs');

function apiKeys(source: string): string[] {
  const match = /const api: VdjDesktopApi = \{([\s\S]*?)\n  \};/.exec(source);
  if (!match) throw new Error('Could not locate VdjDesktopApi implementation');
  const keys: string[] = [];
  for (const line of match[1].split('\n')) {
    const key = /^ {4}([A-Za-z0-9_]+):/.exec(line);
    if (key) keys.push(key[1]);
  }
  return [...new Set(keys)].sort();
}

function matchAll(source: string, re: RegExp): string[] {
  return [...source.matchAll(re)].map((m) => m[1]);
}

describe('desktop backend contract parity', () => {
  it('exposes the same window.vdjApi surface in Blood and Tauri bridges', () => {
    expect(apiKeys(bloodBridge)).toEqual(apiKeys(tauriBridge));
  });

  it('maps every Blood bridge RPC to a Blood server handler', () => {
    const cmds = new Set(matchAll(bloodBridge, /\binvokeBlood(?:<[^>]*>)?\(\s*'([a-z0-9_]+)'/g));
    const handlers = new Set(matchAll(bloodRpc, /\bif cmd == "([a-z0-9_]+)"/g));
    expect(cmds.size).toBeGreaterThan(30);
    for (const cmd of cmds) {
      expect(handlers.has(cmd), `Missing Blood RPC handler for "${cmd}"`).toBe(true);
    }
  });

  it('maps every Tauri bridge command to a registered Rust command', () => {
    const cmds = new Set(matchAll(tauriBridge, /\binvokeTauri(?:<[^>]*>)?\(\s*'([a-z0-9_]+)'/g));
    const handlerBlock = /tauri::generate_handler!\[([\s\S]*?)\]/.exec(tauriLib);
    if (!handlerBlock) throw new Error('Could not locate tauri::generate_handler!');
    const handlers = new Set(
      handlerBlock[1]
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean)
    );
    expect(cmds.size).toBeGreaterThan(30);
    for (const cmd of cmds) {
      expect(handlers.has(cmd), `Missing Tauri command handler for "${cmd}"`).toBe(true);
    }
  });
});
