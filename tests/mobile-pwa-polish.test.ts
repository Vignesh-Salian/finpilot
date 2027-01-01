import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { createApp } from '../src/app';

describe('Mobile Responsiveness, PWA Manifest, Open Graph & WebP Asset Polish', () => {
  let server: http.Server;
  let baseUrl: string;

  beforeEach(async () => {
    const { app } = createApp();
    server = app.listen(0, '127.0.0.1');
    await new Promise<void>(resolve => server.once('listening', resolve));
    const addr = server.address();
    if (!addr || typeof addr === 'string') throw new Error('Failed to bind server');
    baseUrl = `http://127.0.0.1:${addr.port}`;
  });

  afterEach(async () => {
    await new Promise<void>(resolve => server.close(() => resolve()));
  });

  it('serves /manifest.webmanifest with application/manifest+json and valid PWA metadata & icons', async () => {
    const res = await fetch(`${baseUrl}/manifest.webmanifest`);
    assert.equal(res.status, 200);
    assert.match(res.headers.get('content-type') || '', /application\/manifest\+json/i);

    const manifest = await res.json();
    assert.equal(manifest.id, '/');
    assert.equal(manifest.start_url, '/');
    assert.equal(manifest.display, 'standalone');
    assert.equal(manifest.background_color, '#F4F4F1');
    assert.equal(manifest.theme_color, '#0A0807');
    assert.ok(typeof manifest.name === 'string' && manifest.name.includes('FinPilot'));
    assert.equal(manifest.short_name, 'FinPilot');
    assert.ok(Array.isArray(manifest.icons) && manifest.icons.length >= 3);

    const has192 = manifest.icons.some((i: any) => i.sizes === '192x192' && i.type === 'image/png');
    const has512 = manifest.icons.some((i: any) => i.sizes === '512x512' && i.purpose === 'any');
    const hasMaskable = manifest.icons.some((i: any) => i.sizes === '512x512' && i.purpose === 'maskable');
    assert.equal(has192, true);
    assert.equal(has512, true);
    assert.equal(hasMaskable, true);

    for (const icon of manifest.icons) {
      const iconRes = await fetch(`${baseUrl}${icon.src}`);
      assert.equal(iconRes.status, 200, `Expected 200 for icon ${icon.src}`);
      assert.match(iconRes.headers.get('content-type') || '', /image\/png/i);
      const bytes = new Uint8Array(await iconRes.arrayBuffer());
      assert.ok(bytes.byteLength > 1000, `Expected non-empty PNG for ${icon.src}`);
    }
  });

  it('serves WebP hero variants alongside untouched original PNGs and 1200x630 Open Graph preview card', async () => {
    for (const stem of ['capital-light', 'capital-dark']) {
      const pngRes = await fetch(`${baseUrl}/assets/${stem}.png`);
      assert.equal(pngRes.status, 200);
      assert.match(pngRes.headers.get('content-type') || '', /image\/png/i);
      const pngBuf = await pngRes.arrayBuffer();

      const webpRes = await fetch(`${baseUrl}/assets/${stem}.webp`);
      assert.equal(webpRes.status, 200);
      assert.match(webpRes.headers.get('content-type') || '', /image\/webp/i);
      const webpBuf = await webpRes.arrayBuffer();

      assert.ok(webpBuf.byteLength > 10000);
      assert.ok(
        webpBuf.byteLength < pngBuf.byteLength * 0.5,
        `Expected ${stem}.webp (${webpBuf.byteLength}B) to be >50% smaller than PNG (${pngBuf.byteLength}B)`
      );
    }

    const ogRes = await fetch(`${baseUrl}/assets/og-card.png`);
    assert.equal(ogRes.status, 200);
    assert.match(ogRes.headers.get('content-type') || '', /image\/png/i);
    const ogBuf = await ogRes.arrayBuffer();
    assert.ok(ogBuf.byteLength > 10000);
  });

  it('includes viewport-fit=cover, manifest, dual theme-color, Open Graph, WebP <picture>, mobile nav shell, and zero interpolated inline handlers', async () => {
    const htmlPath = path.join(process.cwd(), 'src', 'public', 'index.html');
    const html = fs.readFileSync(htmlPath, 'utf8');

    assert.match(html, /viewport-fit=cover/);
    assert.match(html, /<link\s+rel="manifest"\s+href="\/manifest\.webmanifest"/);
    assert.match(html, /name="theme-color"\s+media="\(prefers-color-scheme:\s*light\)"\s+content="#F4F4F1"/i);
    assert.match(html, /name="theme-color"\s+media="\(prefers-color-scheme:\s*dark\)"\s+content="#0A0807"/i);
    assert.equal(/apple-mobile-web-app-capable/i.test(html), false, 'Should omit deprecated apple-mobile-web-app-capable');

    assert.match(html, /property="og:title"/);
    assert.match(html, /property="og:description"/);
    assert.match(html, /property="og:type"\s+content="website"/);
    assert.match(html, /property="og:image"\s+content="\/assets\/og-card\.png"/);
    assert.match(html, /name="twitter:card"\s+content="summary_large_image"/);

    assert.match(html, /<source\s+srcset="\/assets\/capital-light\.webp"\s+type="image\/webp"/);
    assert.match(html, /<source\s+srcset="\/assets\/capital-dark\.webp"\s+type="image\/webp"/);
    assert.match(html, /id="hero-capital-img-light"[^>]*width="1926"\s+height="373"[^>]*fetchpriority="high"/);
    assert.match(html, /id="hero-capital-img-dark"[^>]*width="1926"\s+height="373"[^>]*fetchpriority="high"/);

    assert.match(html, /id="portal-mobile-menu-btn"/);
    assert.match(html, /id="portal-mobile-drawer"/);
    assert.match(html, /id="mobile-sidebar-toggle-btn"/);
    assert.match(html, /id="mobile-bottom-nav"/);
    assert.match(html, /Tap card to flip/);

    // Preserve Track A1 security invariant: zero interpolated inline event handlers
    const interpolatedHandlers = html.match(/\bon[a-z]+\s*=\s*"[^"]*\$\{/gi) || [];
    assert.equal(interpolatedHandlers.length, 0);
  });
});
