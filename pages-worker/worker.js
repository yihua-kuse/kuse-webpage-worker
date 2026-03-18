/**
 * Cloudflare Worker for *.pages.kuse.ai
 *
 * Serves published AI Pages from R2 storage.
 * Zero external dependencies - only reads from R2 bucket binding.
 *
 * R2 Binding: PAGES_BUCKET (bound to the same bucket used by folder service)
 * Route: *.pages.kuse.ai/*
 */

const BRAND_404_KEY = 'published/_404.html';
const FAVICON_KEY = 'published/_favicon.ico';

const DEFAULT_404_HTML = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Page Not Found - Kuse AI</title>
  <style>
    body {
      font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
      display: flex;
      align-items: center;
      justify-content: center;
      min-height: 100vh;
      margin: 0;
      background: #fafafa;
      color: #333;
    }
    .container {
      text-align: center;
      padding: 2rem;
    }
    h1 {
      font-size: 4rem;
      margin: 0;
      color: #ccc;
    }
    p {
      font-size: 1.2rem;
      color: #666;
      margin: 1rem 0;
    }
    a {
      color: #6366f1;
      text-decoration: none;
    }
    a:hover {
      text-decoration: underline;
    }
  </style>
</head>
<body>
  <div class="container">
    <h1>404</h1>
    <p>This page doesn't exist or has been removed.</p>
    <a href="https://kuse.ai">Go to Kuse AI &rarr;</a>
  </div>
</body>
</html>`;

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const host = url.hostname;

    // Extract slug from subdomain: {slug}.{PAGES_DOMAIN}
    const pagesDomain = (env.PAGES_DOMAIN || 'pages.kuse.ai').replace(/\./g, '\\.');
    const slugMatch = host.match(new RegExp(`^([a-z0-9][a-z0-9-]*[a-z0-9]|[a-z0-9])\\.${pagesDomain}$`));
    if (!slugMatch) {
      return new Response('Not Found', { status: 404 });
    }

    const slug = slugMatch[1];
    const pathname = url.pathname;

    // Handle special paths
    if (pathname === '/robots.txt') {
      return new Response('User-agent: *\nAllow: /\n', {
        headers: { 'Content-Type': 'text/plain' },
      });
    }

    if (pathname === '/favicon.ico') {
      try {
        const favicon = await env.PAGES_BUCKET.get(FAVICON_KEY);
        if (favicon) {
          return new Response(favicon.body, {
            headers: {
              'Content-Type': 'image/x-icon',
              'Cache-Control': 'public, max-age=86400',
            },
          });
        }
      } catch {
        // Fall through to 404
      }
      return new Response(null, { status: 404 });
    }

    // Only serve root path
    if (pathname !== '/' && pathname !== '') {
      return new Response(null, { status: 404 });
    }

    // Fetch published HTML from R2
    const key = `published/${slug}.html`;
    try {
      const object = await env.PAGES_BUCKET.get(key);

      if (object) {
        return new Response(object.body, {
          headers: {
            'Content-Type': 'text/html; charset=utf-8',
            'Cache-Control': 'no-cache',
            'X-Robots-Tag': 'index, follow',
            'Content-Security-Policy': "frame-ancestors 'self' https://*.kuse.ai",
            'X-Content-Type-Options': 'nosniff',
          },
        });
      }
    } catch (err) {
      console.error(`R2 fetch error for key ${key}:`, err);
    }

    // Return branded 404 page
    try {
      const custom404 = await env.PAGES_BUCKET.get(BRAND_404_KEY);
      if (custom404) {
        return new Response(custom404.body, {
          status: 404,
          headers: {
            'Content-Type': 'text/html; charset=utf-8',
            'Cache-Control': 'no-cache',
          },
        });
      }
    } catch {
      // Fall through to default
    }

    return new Response(DEFAULT_404_HTML, {
      status: 404,
      headers: {
        'Content-Type': 'text/html; charset=utf-8',
        'Cache-Control': 'no-cache',
      },
    });
  },
};
