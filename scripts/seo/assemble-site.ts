/**
 * Assembles the deployable site: static landing at the root, Flutter web build under /app/.
 *
 * Usage: ts-node scripts/seo/assemble-site.ts [--build-dir <flutter build/web>] [--out-dir <site dir>]
 * Env:   GOOGLE_SITE_VERIFICATION  optional Search Console token (also read from site.config.json)
 *        INDEXNOW_KEY              optional, writes <key>.txt at the site root
 *        SITE_LASTMOD              optional YYYY-MM-DD for sitemap.xml (default: date of the last git commit
 *                                  that touched the landing sources or privacy policy, else today UTC)
 *
 * The Flutter build must be created with `--base-href /app/`.
 */
import * as fs from 'fs';
import * as path from 'path';
import { execFileSync } from 'child_process';

const ROOT = path.resolve(__dirname, '..', '..');
const LANDING_DIR = path.join(ROOT, 'flutter_app', 'web_landing');
const PRIVACY_MD = path.join(ROOT, 'flutter_app', 'PRIVACY_POLICY.md');
const DOMAIN = 'https://minecraft.lockhead.cloud';

function arg(name: string, fallback: string): string {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 && process.argv[i + 1] ? path.resolve(process.argv[i + 1]) : fallback;
}

function escapeHtml(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function inline(text: string): string {
  let out = escapeHtml(text);
  out = out.replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>');
  out = out.replace(/`(.+?)`/g, '<code>$1</code>');
  out = out.replace(/\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/g, '<a href="$2">$1</a>');
  return out;
}

/** Minimal markdown renderer for the privacy policy (headings, lists, paragraphs, bold, code, links). */
export function renderMarkdown(md: string): string {
  const html: string[] = [];
  let inList = false;
  const closeList = () => {
    if (inList) {
      html.push('</ul>');
      inList = false;
    }
  };
  for (const raw of md.split(/\r?\n/)) {
    const line = raw.trimEnd();
    const heading = /^(#{1,4})\s+(.*)$/.exec(line);
    const item = /^\s*[-*]\s+(.*)$/.exec(line);
    if (heading) {
      closeList();
      // The page title is the single h1, so document sections start at h2.
      const level = Math.min(heading[1].length + 1, 5);
      html.push(`<h${level}>${inline(heading[2])}</h${level}>`);
    } else if (item) {
      if (!inList) {
        html.push('<ul>');
        inList = true;
      }
      html.push(`<li>${inline(item[1])}</li>`);
    } else if (line.trim() === '') {
      closeList();
    } else {
      closeList();
      html.push(`<p>${inline(line)}</p>`);
    }
  }
  closeList();
  return html.join('\n');
}

export function privacyPage(md: string): string {
  const body = renderMarkdown(md.replace(/^#\s+.*\r?\n/, ''));
  const title = 'Privacy Policy | Minecraft Ore Finder';
  const description = 'Privacy policy of the Minecraft Ore & Structure Finder: no accounts, no ads, seeds stay on your device, optional anonymous diagnostics.';
  const ld = {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: [
      { '@type': 'ListItem', position: 1, name: 'Home', item: `${DOMAIN}/` },
      { '@type': 'ListItem', position: 2, name: 'Privacy policy', item: `${DOMAIN}/privacy/` },
    ],
  };
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>${escapeHtml(title)}</title>
<meta name="description" content="${escapeHtml(description)}">
<meta name="robots" content="index, follow">
<link rel="canonical" href="${DOMAIN}/privacy/">
<meta property="og:type" content="website">
<meta property="og:title" content="${escapeHtml(title)}">
<meta property="og:description" content="${escapeHtml(description)}">
<meta property="og:url" content="${DOMAIN}/privacy/">
<meta property="og:image" content="${DOMAIN}/assets/og-image.png">
<meta name="twitter:card" content="summary_large_image">
<link rel="icon" type="image/png" href="/favicon.png">
<link rel="stylesheet" href="/style.css">
<script type="application/ld+json">${JSON.stringify(ld)}</script>
</head>
<body>
<header class="site"><a class="brand" href="/">Minecraft Ore Finder</a><nav aria-label="Main"><a href="/app/">Open app</a></nav></header>
<main class="legal">
<h1>Privacy Policy for Gem, Ore &amp; Struct Finder for MC</h1>
${body}
</main>
<footer class="site"><ul><li><a href="/">Home</a></li><li><a href="/app/">Open app</a></li><li><a href="/privacy/">Privacy policy</a></li><li><a href="#" data-consent-settings>Privacy settings</a></li></ul></footer>
<script src="/consent.js" defer></script>
</body>
</html>
`;
}

function verificationTag(): string {
  let token = process.env.GOOGLE_SITE_VERIFICATION || '';
  const configPath = path.join(LANDING_DIR, 'site.config.json');
  if (!token && fs.existsSync(configPath)) {
    token = JSON.parse(fs.readFileSync(configPath, 'utf8')).googleSiteVerification || '';
  }
  if (!token) return '';
  if (!/^[A-Za-z0-9_-]+$/.test(token)) {
    throw new Error('GOOGLE_SITE_VERIFICATION contains unexpected characters');
  }
  return `<meta name="google-site-verification" content="${token}">`;
}

/** Date (YYYY-MM-DD) of the last commit that changed public content, so lastmod only moves on real changes. */
export function contentLastmod(): string {
  try {
    const out = execFileSync('git', ['log', '-1', '--format=%cs', '--', LANDING_DIR, PRIVACY_MD], { cwd: ROOT, encoding: 'utf8' }).trim();
    if (/^\d{4}-\d{2}-\d{2}$/.test(out)) return out;
  } catch {
    // git unavailable or not a checkout
  }
  return new Date().toISOString().slice(0, 10);
}

export function main(): void {
  const buildDir = arg('build-dir', path.join(ROOT, 'flutter_app', 'build', 'web'));
  const outDir = arg('out-dir', path.join(ROOT, 'flutter_app', 'build', 'site'));
  if (!fs.existsSync(path.join(buildDir, 'index.html'))) {
    throw new Error(`Flutter build not found: ${buildDir}/index.html (run flutter build web --base-href /app/)`);
  }
  const appIndex = fs.readFileSync(path.join(buildDir, 'index.html'), 'utf8');
  if (!/<base href="\/app\/"/.test(appIndex)) {
    throw new Error('Flutter build was not created with --base-href /app/');
  }

  fs.rmSync(outDir, { recursive: true, force: true });
  fs.mkdirSync(outDir, { recursive: true });

  // Flutter app under /app/. Root-level crawler files are served from the landing source.
  fs.cpSync(buildDir, path.join(outDir, 'app'), { recursive: true });
  for (const f of ['robots.txt', 'sitemap.xml']) {
    fs.rmSync(path.join(outDir, 'app', f), { force: true });
  }

  // Transition worker: replaces the old root Flutter service worker so returning visitors drop the old cached app.
  fs.copyFileSync(path.join(LANDING_DIR, 'flutter_service_worker.js'), path.join(outDir, 'flutter_service_worker.js'));

  // Landing
  fs.cpSync(path.join(LANDING_DIR, 'assets'), path.join(outDir, 'assets'), { recursive: true });
  for (const f of ['style.css', 'consent.js', '404.html', 'robots.txt', 'llms.txt']) {
    fs.copyFileSync(path.join(LANDING_DIR, f), path.join(outDir, f));
  }
  const landing = fs.readFileSync(path.join(LANDING_DIR, 'index.html'), 'utf8')
    .replace('<!--GOOGLE_SITE_VERIFICATION-->', verificationTag());
  fs.writeFileSync(path.join(outDir, 'index.html'), landing);

  // Icons referenced by the landing come from the Flutter build.
  const favicon = path.join(buildDir, 'favicon.png');
  if (fs.existsSync(favicon)) fs.copyFileSync(favicon, path.join(outDir, 'favicon.png'));
  const icons = path.join(buildDir, 'icons');
  if (fs.existsSync(icons)) fs.cpSync(icons, path.join(outDir, 'icons'), { recursive: true });

  // Privacy policy
  fs.mkdirSync(path.join(outDir, 'privacy'), { recursive: true });
  fs.writeFileSync(path.join(outDir, 'privacy', 'index.html'), privacyPage(fs.readFileSync(PRIVACY_MD, 'utf8')));

  // Sitemap with current lastmod
  const lastmod = process.env.SITE_LASTMOD || contentLastmod();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(lastmod)) throw new Error('SITE_LASTMOD must be YYYY-MM-DD');
  const sitemap = fs.readFileSync(path.join(LANDING_DIR, 'sitemap.xml'), 'utf8').replace(/{{LASTMOD}}/g, lastmod);
  fs.writeFileSync(path.join(outDir, 'sitemap.xml'), sitemap);

  // IndexNow key file
  const key = process.env.INDEXNOW_KEY;
  if (key) {
    if (!/^[A-Za-z0-9-]{8,128}$/.test(key)) throw new Error('INDEXNOW_KEY must be 8-128 letters, digits or dashes');
    fs.writeFileSync(path.join(outDir, `${key}.txt`), key);
  }

  console.log(`Site assembled in ${outDir}`);
}

if (require.main === module) {
  try {
    main();
  } catch (e) {
    console.error(e instanceof Error ? e.message : e);
    process.exit(1);
  }
}
