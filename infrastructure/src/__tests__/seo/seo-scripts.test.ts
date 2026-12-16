import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import * as vm from 'vm';
import { execFileSync } from 'child_process';

const ROOT = path.resolve(__dirname, '..', '..', '..', '..');
// Loaded by path (not imported) because scripts/ is outside this project's tsc rootDir.
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { renderMarkdown, privacyPage, main: assemble } = require(path.join(ROOT, 'scripts', 'seo', 'assemble-site')) as {
  renderMarkdown: (md: string) => string;
  privacyPage: (md: string) => string;
  main: () => void;
};

describe('renderMarkdown', () => {
  it('shifts headings down one level and renders lists and paragraphs', () => {
    const html = renderMarkdown('# Title\n\nText line\n\n- one\n- two\n');
    expect(html).toContain('<h2>Title</h2>');
    expect(html).toContain('<p>Text line</p>');
    expect(html).toContain('<ul>\n<li>one</li>\n<li>two</li>\n</ul>');
  });

  it('escapes HTML and only links http(s) URLs', () => {
    const html = renderMarkdown('<script>alert(1)</script> [x](javascript:alert(1)) [ok](https://example.org/a)');
    expect(html).not.toContain('<script>');
    expect(html).toContain('&lt;script&gt;');
    expect(html).not.toContain('href="javascript');
    expect(html).toContain('<a href="https://example.org/a">ok</a>');
  });
});

describe('privacyPage', () => {
  it('has one h1, a canonical URL and a consent settings link', () => {
    const html = privacyPage('# Policy\n\n## Data\n\nNothing.');
    expect(html.match(/<h1\b/g)).toHaveLength(1);
    expect(html).toContain('rel="canonical" href="https://minecraft.lockhead.cloud/privacy/"');
    expect(html).toContain('data-consent-settings');
  });
});

describe('assemble-site and validate-seo', () => {
  let tmp: string;
  let savedArgv: string[];
  beforeEach(() => {
    tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'seo-'));
    savedArgv = process.argv;
  });
  afterEach(() => {
    process.argv = savedArgv;
    fs.rmSync(tmp, { recursive: true, force: true });
  });

  function stubBuild(indexHtml: string): string {
    const dir = path.join(tmp, 'web');
    fs.mkdirSync(dir);
    fs.writeFileSync(path.join(dir, 'index.html'), indexHtml);
    fs.writeFileSync(path.join(dir, 'main.dart.js'), '//');
    fs.writeFileSync(path.join(dir, 'flutter.js'), '//');
    return dir;
  }

  it('rejects a build without --base-href /app/', () => {
    const dir = stubBuild('<html><head><base href="/"></head></html>');
    process.argv = ['node', 'x', '--build-dir', dir, '--out-dir', path.join(tmp, 'site')];
    expect(() => assemble()).toThrow('--base-href /app/');
  });

  it('rejects a missing build', () => {
    process.argv = ['node', 'x', '--build-dir', path.join(tmp, 'none'), '--out-dir', path.join(tmp, 'site')];
    expect(() => assemble()).toThrow('Flutter build not found');
  });

  it('rejects invalid SITE_LASTMOD and INDEXNOW_KEY', () => {
    const dir = stubBuild('<html><head><base href="/app/"></head></html>');
    process.argv = ['node', 'x', '--build-dir', dir, '--out-dir', path.join(tmp, 'site')];
    process.env.SITE_LASTMOD = 'yesterday';
    expect(() => assemble()).toThrow('SITE_LASTMOD');
    process.env.SITE_LASTMOD = '2025-01-02';
    process.env.INDEXNOW_KEY = '../bad';
    expect(() => assemble()).toThrow('INDEXNOW_KEY');
    delete process.env.SITE_LASTMOD;
    delete process.env.INDEXNOW_KEY;
  });

  it('assembles a site that passes validation and includes the transition worker', () => {
    const dir = stubBuild('<html><head><base href="/app/"><title>App</title><link rel="canonical" href="https://minecraft.lockhead.cloud/app/"></head></html>');
    const out = path.join(tmp, 'site');
    process.argv = ['node', 'x', '--build-dir', dir, '--out-dir', out];
    process.env.SITE_LASTMOD = '2025-01-02';
    try {
      assemble();
    } finally {
      delete process.env.SITE_LASTMOD;
    }
    expect(fs.existsSync(path.join(out, 'app', 'main.dart.js'))).toBe(true);
    expect(fs.existsSync(path.join(out, 'privacy', 'index.html'))).toBe(true);
    expect(fs.readFileSync(path.join(out, 'flutter_service_worker.js'), 'utf8')).toContain('unregister');
    expect(fs.readFileSync(path.join(out, 'sitemap.xml'), 'utf8')).toContain('2025-01-02');
    const result = execFileSync('node', ['-r', 'ts-node/register/transpile-only', path.join(ROOT, 'scripts/seo/validate-seo.ts'), '--site-dir', out], {
      cwd: ROOT,
      encoding: 'utf8',
      env: { ...process.env, TS_NODE_COMPILER_OPTIONS: '{"module":"commonjs"}' },
    });
    expect(result).toContain('SEO validation passed');
  });

  it('fails validation when a search bot is blocked or a training crawler is allowed', () => {
    const dir = stubBuild('<html><head><base href="/app/"><title>App</title></head></html>');
    const out = path.join(tmp, 'site');
    process.argv = ['node', 'x', '--build-dir', dir, '--out-dir', out];
    assemble();
    const robotsPath = path.join(out, 'robots.txt');
    const good = fs.readFileSync(robotsPath, 'utf8');
    expect(good).toMatch(/User-agent: OAI-SearchBot\nAllow: \//);
    expect(good).toMatch(/User-agent: GPTBot\nDisallow: \//);
    fs.writeFileSync(robotsPath, good.replace('User-agent: GPTBot\nDisallow: /', 'User-agent: GPTBot\nAllow: /'));
    let output = '';
    try {
      execFileSync('node', ['-r', 'ts-node/register/transpile-only', path.join(ROOT, 'scripts/seo/validate-seo.ts'), '--site-dir', out], {
        cwd: ROOT,
        encoding: 'utf8',
        stdio: 'pipe',
        env: { ...process.env, TS_NODE_COMPILER_OPTIONS: '{"module":"commonjs"}' },
      });
    } catch (e) {
      const err = e as { stdout?: string; stderr?: string };
      output = `${err.stdout ?? ''}${err.stderr ?? ''}`;
    }
    expect(output).toContain('training crawler GPTBot must be disallowed');
  });
});

describe('consent.js', () => {
  function load(initial: string | null, pathname = '/') {
    const store: Record<string, string> = initial ? { lckhd_consent: initial } : {};
    const body: any[] = [];
    const reload = jest.fn();
    const makeEl = () => {
      const el: any = { children: [], listeners: {}, style: {}, setAttribute() {}, appendChild(c: any) { el.children.push(c); }, addEventListener(t: string, f: any) { el.listeners[t] = f; }, remove() { el.removed = true; } };
      return el;
    };
    const ctx: any = {
      window: {
        location: { pathname, reload },
        localStorage: { getItem: (k: string) => store[k] ?? null, setItem: (k: string, v: string) => { store[k] = v; }, removeItem: (k: string) => { delete store[k]; } },
        dispatchEvent: jest.fn(),
      },
      CustomEvent: function (this: any, t: string, o: any) { this.type = t; this.detail = o.detail; },
      document: {
        readyState: 'complete',
        body: { appendChild: (c: any) => body.push(c) },
        head: { appendChild: () => undefined },
        getElementById: (id: string) => body.find((b) => b.id === id && !b.removed) || null,
        createElement: makeEl,
        createTextNode: (t: string) => ({ t }),
        querySelectorAll: () => [],
        addEventListener: () => undefined,
      },
    };
    ctx.window.document = ctx.document;
    vm.runInNewContext(fs.readFileSync(path.join(ROOT, 'flutter_app/web_landing/consent.js'), 'utf8'), ctx);
    return { ctx, store, body, reload };
  }

  it('shows the banner only when no choice is stored', () => {
    expect(load(null).body.some((b) => b.id === 'consent-banner')).toBe(true);
    expect(load('denied').body.some((b) => b.id === 'consent-banner')).toBe(false);
  });

  it('stores the choice and lets the visitor withdraw it', () => {
    const { ctx, store, body } = load('granted');
    ctx.window.lckhdConsent.reopen();
    expect(store.lckhd_consent).toBeUndefined();
    const banner = body.find((b) => b.id === 'consent-banner');
    const reject = banner.children.find((c: any) => c.id === 'consent-reject');
    reject.listeners.click();
    expect(store.lckhd_consent).toBe('denied');
  });

  it('reloads the app when withdrawing consent from /app/', () => {
    const { ctx, body, reload } = load('granted', '/app/');
    ctx.window.lckhdConsent.reopen();
    const banner = body.filter((b) => b.id === 'consent-banner').pop();
    banner.children.find((c: any) => c.id === 'consent-reject').listeners.click();
    expect(reload).toHaveBeenCalled();
  });
});
