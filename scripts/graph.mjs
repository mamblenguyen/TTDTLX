#!/usr/bin/env node
// One command: build the graphify knowledge graph of this repo, export it as an
// Obsidian vault, and open that vault in Obsidian.
//
//   npm run graph              build (code only, local AST, no LLM) + export + open
//   npm run graph -- --no-open build + export, don't launch Obsidian
//   npm run graph -- --force   full re-scan (ignore the incremental cache)
//
// Output: graphify-out/ (graph.html, GRAPH_REPORT.md, graph.json) and
// graphify-out/obsidian/ (the vault). Needs `graphify` (uv tool install graphifyy)
// and Obsidian installed.
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import { dirname, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const vaultDir = join(root, 'graphify-out', 'obsidian');
const args = process.argv.slice(2);
const noOpen = args.includes('--no-open');
const force = args.includes('--force');

function run(cmd, cmdArgs) {
  console.log(`\n> ${cmd} ${cmdArgs.join(' ')}`);
  const r = spawnSync(cmd, cmdArgs, { cwd: root, stdio: 'inherit' });
  if (r.error?.code === 'ENOENT') {
    console.error(`\n'${cmd}' not found. Install it: uv tool install graphifyy`);
    process.exit(1);
  }
  if (r.status !== 0) process.exit(r.status ?? 1);
}

// 1. Build / incrementally update the graph from code (local tree-sitter, no API key).
run('graphify', ['extract', '.', '--code-only', ...(force ? ['--force'] : [])]);

// 2. Cluster into subsystems, write GRAPH_REPORT.md + graph.html (no LLM naming).
run('graphify', ['cluster-only', '.', '--no-label']);

// 3. Export the graph as an Obsidian vault (notes + graph.canvas).
run('graphify', ['export', 'obsidian', '--dir', vaultDir]);

if (noOpen) {
  console.log(`\nVault ready: ${vaultDir}`);
  process.exit(0);
}

// 4. Open the vault in Obsidian.
const obsidianRunning = () => {
  if (process.platform !== 'win32') return false;
  const r = spawnSync('tasklist', ['/FI', 'IMAGENAME eq Obsidian.exe', '/NH'], { encoding: 'utf8' });
  return /Obsidian\.exe/i.test(r.stdout ?? '');
};

// Obsidian only opens folders it knows as vaults. Register ours in its config
// (only while Obsidian is closed — a running Obsidian would overwrite the file).
function ensureVaultRegistered() {
  const cfgDir = process.platform === 'win32'
    ? join(process.env.APPDATA ?? '', 'obsidian')
    : process.platform === 'darwin'
      ? join(process.env.HOME ?? '', 'Library', 'Application Support', 'obsidian')
      : join(process.env.HOME ?? '', '.config', 'obsidian');
  const cfgFile = join(cfgDir, 'obsidian.json');
  let cfg = { vaults: {} };
  if (existsSync(cfgFile)) {
    try { cfg = JSON.parse(readFileSync(cfgFile, 'utf8')); } catch { return false; }
  }
  cfg.vaults ??= {};
  const norm = (p) => resolve(p).toLowerCase().replace(/[\\/]+$/, '');
  if (Object.values(cfg.vaults).some((v) => norm(v.path) === norm(vaultDir))) return true;
  if (obsidianRunning()) return false;
  cfg.vaults[randomBytes(8).toString('hex')] = { path: vaultDir.split('/').join(sep), ts: Date.now(), open: true };
  mkdirSync(cfgDir, { recursive: true });
  writeFileSync(cfgFile, JSON.stringify(cfg));
  return true;
}

const registered = ensureVaultRegistered();
// Land on the canvas (whole-graph overview) inside the vault.
const uri = `obsidian://open?path=${encodeURIComponent(join(vaultDir, 'graph.canvas'))}`;
const obsidianExe = join(process.env.LOCALAPPDATA ?? '', 'Programs', 'Obsidian', 'Obsidian.exe');
if (process.platform === 'win32' && existsSync(obsidianExe)) {
  spawn(obsidianExe, [uri], { detached: true, stdio: 'ignore' }).unref();
} else if (process.platform === 'win32') {
  spawnSync('rundll32', ['url.dll,FileProtocolHandler', uri], { stdio: 'ignore' });
} else {
  spawnSync(process.platform === 'darwin' ? 'open' : 'xdg-open', [uri], { stdio: 'ignore' });
}

console.log(`\nVault: ${vaultDir}`);
if (!registered) {
  console.log('Obsidian is open and does not know this vault yet: close Obsidian and rerun,');
  console.log('or in Obsidian choose "Open folder as vault" and pick the folder above.');
}
