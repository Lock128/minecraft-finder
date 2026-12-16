/**
 * Validates the assembled site for basic SEO requirements.
 *
 * Usage: ts-node scripts/seo/validate-seo.ts [--site-dir <dir>]   (default: flutter_app/build/site)
 * Exits non-zero when any check fails. Checks the landing and static pages (/, /privacy/);
 * the Flutter app under /app/ is only checked for canonical/title presence.
 */
import * as fs from 'fs';
import * as path from 'path';

const ROOT = path.resolve(__dirname, '..', '..');
const DOMAIN = 'https://minecraft.lockhead.cloud';
const PLACEHOLDERS = ['your-domain.com', 'example.com', 'codemagic.app'];

const i = process.argv.indexOf('--site-dir');
const siteDir = i >= 0 && process.argv[i + 1] ? path.resolve(process.argv[i + 1]) : path.join(ROOT, 'flutter_app', 'build', 'site');

const errors: string[] = [];
const fail = (where: string, msg: string) => errors.push(`${where}: ${msg}`);

function read(rel: string): string | null {
  const file = path.join(siteDir, rel);
  return fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : null;
}

function decode(text: string): string {
  return text.replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'");
}

function metaContent(html: string, attr: 'name' | 'property', key: string): string | null {
  for (const tag of html.match(/<meta\b[^>]*>/gi) || []) {
    const k = new RegExp(`${attr}\\s*=\\s*["']${key}["']`, 'i').test(tag);
    if (!k) continue;
    const c = /content\s*=\s*"([^"]*)"|content\s*=\s*'([^']*)'/i.exec(tag);
    if (c) return decode(c[1] ?? c[2]);
  }
  return null;
}

/** Resolves an internal URL path to a file in the site dir; returns true if it exists. */
function internalTargetExists(urlPath: string): boolean {
  const clean = decodeURIComponent(urlPath.split('#')[0].split('?')[0]);
  if (clean === '' ) return true;
  const target = path.join(siteDir, clean);
  if (!target.startsWith(siteDir)) return false;
  if (fs.existsSync(target) && fs.statSync(target).isFile()) return true;
  return fs.existsSync(path.join(target, 'index.html'));
}

function checkPage(rel: string, strict: boolean): void {
  const html = read(rel);
  if (html === null) {
    fail(rel, 'file not found');
    return;
  }

  const title = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(html);
  if (!title) fail(rel, 'missing <title>');
  else if (decode(title[1]).trim().length > 60) fail(rel, `title longer than 60 characters (${decode(title[1]).trim().length})`);

  const canonical = /<link\b[^>]*rel\s*=\s*["']canonical["'][^>]*>/i.exec(html);
  const href = canonical ? /href\s*=\s*"([^"]*)"/i.exec(canonical[0]) : null;
  if (!href) fail(rel, 'missing canonical link');
  else if (!href[1].startsWith(`${DOMAIN}/`)) fail(rel, `canonical not on ${DOMAIN}: ${href[1]}`);

  if (!strict) return;

  const description = metaContent(html, 'name', 'description');
  if (description === null) fail(rel, 'missing meta description');
  else if (description.length < 100 || description.length > 160) fail(rel, `meta description length ${description.length} not in 100-160`);

  const h1Count = (html.match(/<h1\b/gi) || []).length;
  if (h1Count !== 1) fail(rel, `expected exactly one h1, found ${h1Count}`);

  for (const img of html.match(/<img\b[^>]*>/gi) || []) {
    if (!/\balt\s*=\s*"[^"]*"/i.test(img)) fail(rel, `img without alt: ${img.slice(0, 80)}`);
  }

  const ld = [...html.matchAll(/<script\b[^>]*type\s*=\s*["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)];
  if (ld.length === 0) fail(rel, 'no JSON-LD found');
  for (const block of ld) {
    try {
      JSON.parse(block[1]);
    } catch (e) {
      fail(rel, `JSON-LD does not parse: ${(e as Error).message}`);
    }
  }

  const baseDir = path.posix.dirname('/' + rel.replace(/\\/g, '/'));
  for (const m of html.matchAll(/<a\b[^>]*\bhref\s*=\s*"([^"]*)"/gi)) {
    const link = decode(m[1]);
    if (/^(mailto:|tel:|javascript:|#)/i.test(link) || link === '') continue;
    let urlPath: string | null = null;
    if (link.startsWith(DOMAIN)) urlPath = link.slice(DOMAIN.length) || '/';
    else if (/^[a-z][a-z0-9+.-]*:|^\/\//i.test(link)) continue;
    else urlPath = link.startsWith('/') ? link : path.posix.join(baseDir, link);
    if (!internalTargetExists(urlPath)) fail(rel, `broken internal link: ${link}`);
  }
}

checkPage('index.html', true);
checkPage('privacy/index.html', false);
checkPage('app/index.html', false);
if (read('404.html') === null) fail('404.html', 'file not found');

const robots = read('robots.txt');
if (robots === null) fail('robots.txt', 'file not found');
else {
  if (!new RegExp(`^Sitemap:\\s*${DOMAIN}/sitemap\\.xml\\s*$`, 'mi').test(robots)) fail('robots.txt', `missing Sitemap: ${DOMAIN}/sitemap.xml`);
  for (const p of PLACEHOLDERS) if (robots.includes(p)) fail('robots.txt', `placeholder domain ${p}`);
  const groups = new Map<string, string>();
  let agents: string[] = [];
  let lastWasAgent = false;
  for (const raw of robots.split(/\r?\n/)) {
    const line = raw.replace(/#.*/, '').trim();
    const m = /^([A-Za-z-]+)\s*:\s*(.*)$/.exec(line);
    if (!m) continue;
    const key = m[1].toLowerCase();
    if (key === 'user-agent') {
      if (!lastWasAgent) agents = [];
      agents.push(m[2].toLowerCase());
      lastWasAgent = true;
    } else {
      if (key === 'allow' || key === 'disallow') for (const a of agents) groups.set(a, `${groups.get(a) ?? ''}${key}:${m[2]};`);
      lastWasAgent = false;
    }
  }
  const SEARCH_BOTS = ['OAI-SearchBot', 'ChatGPT-User', 'PerplexityBot', 'Perplexity-User', 'Claude-SearchBot', 'Claude-User', 'DuckAssistBot'];
  const TRAINING_BOTS = ['GPTBot', 'CCBot', 'ClaudeBot', 'Google-Extended', 'Applebot-Extended', 'Bytespider', 'Meta-ExternalAgent', 'cohere-ai'];
  if (!(groups.get('*') ?? '').includes('allow:/;')) fail('robots.txt', 'User-agent: * must Allow: /');
  for (const b of SEARCH_BOTS) {
    const g = groups.get(b.toLowerCase());
    if (!g || g.includes('disallow:/;') || !g.includes('allow:/;')) fail('robots.txt', `search bot ${b} must be allowed`);
  }
  for (const b of TRAINING_BOTS) {
    if (!(groups.get(b.toLowerCase()) ?? '').includes('disallow:/;')) fail('robots.txt', `training crawler ${b} must be disallowed`);
  }
}

const sitemap = read('sitemap.xml');
if (sitemap === null) fail('sitemap.xml', 'file not found');
else {
  const urls = [...sitemap.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1].trim());
  if (urls.length === 0) fail('sitemap.xml', 'no URLs');
  for (const url of urls) {
    if (!url.startsWith(`${DOMAIN}/`)) fail('sitemap.xml', `URL not on ${DOMAIN}: ${url}`);
    else if (!internalTargetExists(url.slice(DOMAIN.length))) fail('sitemap.xml', `no file for URL: ${url}`);
    if (url.includes('#')) fail('sitemap.xml', `hash URL not crawlable: ${url}`);
  }
  if (sitemap.includes('{{')) fail('sitemap.xml', 'unreplaced template placeholder');
  for (const p of PLACEHOLDERS) if (sitemap.includes(p)) fail('sitemap.xml', `placeholder domain ${p}`);
}

if (read('flutter_service_worker.js') === null) fail('flutter_service_worker.js', 'file not found (root transition worker)');
if (read('llms.txt') === null) fail('llms.txt', 'file not found');

if (errors.length > 0) {
  console.error(`SEO validation failed with ${errors.length} problem(s):`);
  for (const e of errors) console.error(`  - ${e}`);
  process.exit(1);
}
console.log(`SEO validation passed for ${siteDir}`);
