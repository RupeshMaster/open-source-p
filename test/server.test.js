import assert from 'node:assert/strict';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { createStaticServer, resolveStaticPath } from '../src/server.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

test('resolveStaticPath only serves the page and its modules', () => {
  assert.equal(resolveStaticPath('/', ROOT), path.join(ROOT, 'index.html'));
  assert.equal(resolveStaticPath('/web/app.js?v=1', ROOT), path.join(ROOT, 'web', 'app.js'));
  assert.equal(resolveStaticPath('/src/query.js', ROOT), path.join(ROOT, 'src', 'query.js'));

  assert.equal(resolveStaticPath('/package.json', ROOT), null);
  assert.equal(resolveStaticPath('/.git/config', ROOT), null);
  assert.equal(resolveStaticPath('/test/helpers.js', ROOT), null);
  assert.equal(resolveStaticPath('/web/../package.json', ROOT), null);
  assert.equal(resolveStaticPath('/web/%2e%2e/%2e%2e/etc/passwd', ROOT), null);
  assert.equal(resolveStaticPath('/%E0%A4%A', ROOT), null);
});

let server;
let origin;

before(async () => {
  server = createStaticServer(ROOT);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  origin = `http://127.0.0.1:${server.address().port}`;
});

after(() => new Promise((resolve) => server.close(resolve)));

test('serves the page and its scripts with the right content types', async () => {
  const page = await fetch(`${origin}/`);
  assert.equal(page.status, 200);
  assert.match(page.headers.get('content-type'), /^text\/html/);
  assert.match(await page.text(), /<title>Open Source Finder<\/title>/);

  const script = await fetch(`${origin}/web/app.js`);
  assert.equal(script.status, 200);
  assert.match(script.headers.get('content-type'), /^text\/javascript/);
  await script.arrayBuffer();
});

test('answers 404 for anything else', async () => {
  for (const target of ['/package.json', '/web/missing.js', '/src']) {
    const response = await fetch(`${origin}${target}`);
    assert.equal(response.status, 404, target);
    await response.arrayBuffer();
  }
  const post = await fetch(`${origin}/`, { method: 'POST' });
  assert.equal(post.status, 404);
  await post.arrayBuffer();
});
