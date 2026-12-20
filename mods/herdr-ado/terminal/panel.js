#!/usr/bin/env node
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawn, spawnSync } from 'node:child_process';
import { createAz } from '../core/az.js';
import { isWebUrl, opener } from '../core/browser.js';
import { DEFAULT_CONFIG, validateConfig } from '../core/config.js';
import { parseRepo, resolveRemote } from '../core/remote.js';
import { createApp } from './app.js';
import { ESC } from './ansi.js';
import { run, tempFile } from './node-runner.js';

if (process.argv.includes('--help')) {
  console.log('Usage: node panel.js [<org>/<project>/<repo> | ADO URL]');
} else {
  const configPath = join(dirname(fileURLToPath(import.meta.url)), '..', 'config.json');
  if (!existsSync(configPath)) writeFileSync(configPath, `${JSON.stringify(DEFAULT_CONFIG, null, 2)}\n`);
  let config;
  try {
    config = validateConfig(JSON.parse(readFileSync(configPath, 'utf8')));
  } catch (error) {
    console.error(`herdr-ado: invalid config ${configPath}\n${error.message}`);
    process.exit(1);
  }
  const az = createAz({ run, tempFile });
  const restore = () => {
    if (process.stdin.isTTY) process.stdin.setRawMode(false);
    process.stdout.write(`${ESC}?25h${ESC}?1049l`);
  };
  const enter = () => {
    process.stdout.write(`${ESC}?1049h${ESC}?25l`);
    process.stdin.setRawMode(true);
    process.stdin.resume();
  };
  process.on('exit', restore);
  process.on('SIGTERM', () => process.exit(0));
  process.on('SIGHUP', () => process.exit(0));
  const cacheDir = join(dirname(fileURLToPath(import.meta.url)), '..', '.cache');
  const hasCommand = (name, args = ['--version']) => {
    const check = spawnSync(name, args, { stdio: 'ignore' });
    return !check.error && check.status === 0;
  };
  const renderMarkdownSegment = (md, width, useGlow) => {
    if (!useGlow || !md.trim()) return md;
    const glow = spawnSync('glow', ['-s', 'dark', '-w', String(width), '-'], {
      input: md,
      encoding: 'utf8',
      env: { ...process.env, CLICOLOR_FORCE: '1' },
    });
    return (!glow.error && glow.status === 0 && glow.stdout) ? glow.stdout : md;
  };
  const ensureCachedImages = async (imageRefs = [], repoInfo = null) => {
    const pathById = new Map();
    if (!imageRefs.length) return pathById;
    mkdirSync(cacheDir, { recursive: true });
    for (const ref of imageRefs.slice(0, 10)) {
      const fullPath = join(cacheDir, `${ref.id}${ref.ext}`);
      if (existsSync(fullPath)) {
        pathById.set(ref.id, fullPath);
        continue;
      }
      if (!repoInfo) continue;
      try {
        await az.downloadAttachment(repoInfo, ref.projectId, ref.id, fullPath);
        if (existsSync(fullPath)) pathById.set(ref.id, fullPath);
      } catch {
        // Leave missing images as their original Markdown links.
      }
    }
    return pathById;
  };
  const renderMarkdownWithImages = async (text, imageRefs = [], repoInfo = null) => {
    const width = Math.max(40, (process.stdout.columns || 80) - 2);
    const useGlow = hasCommand('glow');
    const useViu = imageRefs.length > 0 && hasCommand('viu');
    if (!useViu) return renderMarkdownSegment(text, width, useGlow);
    // Download only missing images into the same .cache folder used by the GUI mod.
    const refById = new Map(imageRefs.map((ref) => [ref.id, ref]));
    const pathById = await ensureCachedImages(imageRefs, repoInfo);
    const imgPattern = /!\[([^\]]*)\]\((https?:\/\/[^)\s]+)\)/g;
    const parts = [];
    let lastIndex = 0;
    let match;
    while ((match = imgPattern.exec(text)) !== null) {
      const before = text.slice(lastIndex, match.index);
      if (before.trim()) parts.push(renderMarkdownSegment(before, width, useGlow));
      const attMatch = match[2].match(/\/([^/]+)\/_apis\/wit\/attachments\/([0-9a-f-]{36})/i);
      const localPath = attMatch ? pathById.get(attMatch[2]) : null;
      const ref = attMatch ? refById.get(attMatch[2]) : null;
      if (localPath) {
        // Default to blocks because `less -R` strips Kitty/iTerm/Sixel graphics escape sequences.
        const protocol = process.env.HERDR_ADO_VIU_PROTOCOL || 'blocks';
        const viuArgs = protocol === 'blocks'
          ? ['-b', '-w', String(Math.min(width, 100)), localPath]
          : ['--protocol', protocol, '-w', String(Math.min(width, 100)), localPath];
        const viu = spawnSync('viu', viuArgs, {
          encoding: 'utf8',
          env: { ...process.env, CLICOLOR_FORCE: '1' },
        });
        if (!viu.error && viu.status === 0 && viu.stdout) {
          const label = ref?.name || match[1] || 'image';
          // Always keep the original URL below the preview so users can Cmd-click/open the full image.
          parts.push(`\n${viu.stdout.trimEnd()}\n[${label}] ${match[2]}\n`);
        } else {
          parts.push(renderMarkdownSegment(match[0], width, useGlow));
        }
      } else {
        parts.push(renderMarkdownSegment(match[0], width, useGlow));
      }
      lastIndex = match.index + match[0].length;
    }
    const rest = text.slice(lastIndex);
    if (rest.trim()) parts.push(renderMarkdownSegment(rest, width, useGlow));
    return parts.join('\n');
  };
  let pagingDirect = false;
  const waitForReturnKey = () => new Promise((resolve) => {
    pagingDirect = true;
    const onData = (chunk) => {
      const s = String(chunk);
      if (s === '\r' || s === '\n' || s === 'q' || s === 'Q' || s === '\x1b' || s === '\x03') {
        process.stdin.off('data', onData);
        pagingDirect = false;
        resolve();
      }
    };
    process.stdin.setRawMode(true);
    process.stdin.resume();
    process.stdin.on('data', onData);
  });
  const printDirectWithImages = async (text, imageRefs = [], repoInfo = null) => {
    const width = Math.max(40, (process.stdout.columns || 80) - 2);
    const useGlow = hasCommand('glow');
    const useViu = imageRefs.length > 0 && hasCommand('viu');
    const refById = new Map(imageRefs.map((ref) => [ref.id, ref]));
    const pathById = useViu ? await ensureCachedImages(imageRefs, repoInfo) : new Map();
    const protocol = process.env.HERDR_ADO_VIU_PROTOCOL || 'auto';
    // Leave alternate screen so the terminal keeps full scrollback and native graphics protocols work.
    restore();
    process.stdout.write('\n');
    const imgPattern = /!\[([^\]]*)\]\((https?:\/\/[^)\s]+)\)/g;
    let lastIndex = 0;
    let match;
    while ((match = imgPattern.exec(text)) !== null) {
      const before = text.slice(lastIndex, match.index);
      if (before.trim()) process.stdout.write(`${renderMarkdownSegment(before, width, useGlow)}\n`);
      const attMatch = match[2].match(/\/([^/]+)\/_apis\/wit\/attachments\/([0-9a-f-]{36})/i);
      const localPath = attMatch ? pathById.get(attMatch[2]) : null;
      const ref = attMatch ? refById.get(attMatch[2]) : null;
      if (localPath && useViu) {
        // Inherit stdio so viu sees the real TTY and uses high-res Kitty/iTerm/Sixel automatically.
        const viuArgs = ['--protocol', protocol, '-w', String(Math.min(width, 100)), localPath];
        const viu = spawnSync('viu', viuArgs, { stdio: ['ignore', 'inherit', 'inherit'] });
        const label = ref?.name || match[1] || 'image';
        if (!viu.error && viu.status === 0) {
          process.stdout.write(`\n[${label}] ${match[2]}\n\n`);
        } else {
          process.stdout.write(`${renderMarkdownSegment(match[0], width, useGlow)}\n`);
        }
      } else {
        process.stdout.write(`${renderMarkdownSegment(match[0], width, useGlow)}\n`);
      }
      lastIndex = match.index + match[0].length;
    }
    const rest = text.slice(lastIndex);
    if (rest.trim()) process.stdout.write(`${renderMarkdownSegment(rest, width, useGlow)}\n`);
    process.stdout.write('\n--- Press Enter, q, or Esc to return (scroll with terminal scrollback) ---\n');
    await waitForReturnKey();
    enter();
  };
  const terminal = {
    columns: () => process.stdout.columns || 80,
    rows: () => process.stdout.rows || 24,
    write: (text) => process.stdout.write(text),
    quit: () => process.exit(0),
    pageText: async (text, options = {}) => {
      if (options.markdown && options.direct) {
        await printDirectWithImages(text, options.imageRefs, options.repo);
        return;
      }
      let rendered = text;
      if (options.markdown) {
        rendered = await renderMarkdownWithImages(text, options.imageRefs, options.repo);
      }
      restore();
      const result = spawnSync('less', ['-R'], { input: rendered, stdio: ['pipe', 'inherit', 'inherit'] });
      if (result.error?.code === 'ENOENT')
        spawnSync('more', [], { input: rendered, stdio: ['pipe', 'inherit', 'inherit'] });
      enter();
    },
    openUrl: (url, onError) => {
      if (!isWebUrl(url)) return onError(new Error('not an https:// link'));
      const child = spawn(opener(process.platform), [url], {
        stdio: 'ignore', detached: true,
      });
      child.on('error', onError);
      child.unref();
    },
  };
  const repo = process.argv[2] ? parseRepo(process.argv[2]) : null;
  if (process.argv[2] && !repo) throw new Error('Invalid repository; use org/project/repo or an ADO URL');
  const app = createApp({
    az, config, repo, terminal,
    currentSpace: async () => ({ label: basename(process.cwd()) }),
    spaceFolder: async () => process.cwd(),
    resolveRemote: (folder) => resolveRemote(run, folder, null),
  });
  enter();
  process.stdin.setEncoding('utf8');
  process.stdin.on('data', (data) => {
    if (!pagingDirect) app.handleInput(data);
  });
  process.stdout.on('resize', app.render);
  app.render();
  if (repo) app.refresh();
  else app.watchSpace();
  setInterval(app.refresh, config.refresh_seconds * 1000);
}
