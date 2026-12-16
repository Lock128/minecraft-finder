/**
 * Submits the sitemap URLs to IndexNow. Does nothing when INDEXNOW_KEY is unset.
 * Usage: ts-node scripts/seo/ping-indexnow.ts [--site-dir <dir>]
 * The key file <key>.txt is written by assemble-site.ts. The key is never logged.
 */
import * as fs from 'fs';
import * as path from 'path';

const HOST = 'minecraft.lockhead.cloud';
const ROOT = path.resolve(__dirname, '..', '..');

async function main(): Promise<void> {
  const key = process.env.INDEXNOW_KEY;
  if (!key) {
    console.log('INDEXNOW_KEY not set, skipping IndexNow ping');
    return;
  }
  const i = process.argv.indexOf('--site-dir');
  const siteDir = i >= 0 && process.argv[i + 1] ? path.resolve(process.argv[i + 1]) : path.join(ROOT, 'flutter_app', 'build', 'site');
  const sitemap = fs.readFileSync(path.join(siteDir, 'sitemap.xml'), 'utf8');
  const urlList = [...sitemap.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]);
  if (urlList.length === 0) throw new Error('No URLs found in sitemap.xml');

  const response = await fetch('https://api.indexnow.org/indexnow', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json; charset=utf-8' },
    body: JSON.stringify({ host: HOST, key, keyLocation: `https://${HOST}/${key}.txt`, urlList }),
  });
  console.log(`IndexNow responded with HTTP ${response.status} for ${urlList.length} URLs`);
  if (response.status >= 400) process.exitCode = 1;
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
