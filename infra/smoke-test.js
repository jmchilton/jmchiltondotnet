// Check a deployed static site.
// Usage: node infra/smoke-test.js <base-url> [--dist DIR] [--sample N] [--www URL]
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { parseArgs } from 'node:util';

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    dist: { type: 'string' },
    sample: { type: 'string', default: '300' },
    www: { type: 'string' },
  },
});
const base = positionals[0]?.replace(/\/$/, '');
if (!base) throw new Error('usage: smoke-test.js <base-url> [--dist DIR] [--sample N] [--www URL]');

let checks = 0;
const failures = [];
const check = (ok, message) => {
  checks += 1;
  if (!ok) failures.push(message);
};
const get = (url) => fetch(url, { redirect: 'manual', signal: AbortSignal.timeout(20_000) });
const sha = (data) => createHash('sha256').update(data).digest('hex');

async function expectRedirect(url, target) {
  const response = await get(url);
  const actual = new URL(response.headers.get('location') ?? '', url).href;
  check(
    response.status === 301 && actual === target,
    `${url}: ${response.status} -> ${actual}, want 301 -> ${target}`
  );
}

async function expectFile(path, file) {
  const response = await get(base + path);
  const body = Buffer.from(await response.arrayBuffer());
  check(response.status === 200, `${path}: status ${response.status}`);
  check(sha(body) === sha(readFileSync(file)), `${path}: content differs from ${file}`);
}

async function inBatches(items, worker, size = 16) {
  const queue = [...items];
  await Promise.all(
    Array.from({ length: size }, async () => {
      for (let item = queue.shift(); item; item = queue.shift())
        await worker(item).catch((error) =>
          check(false, `${JSON.stringify(item)}: ${error.message}`)
        );
    })
  );
}

async function basics() {
  const home = await get(`${base}/`);
  check(home.status === 200, `/: status ${home.status}`);
  check(home.headers.get('content-type')?.startsWith('text/html'), '/: not text/html');
  check(['gzip', 'br', 'zstd'].includes(home.headers.get('content-encoding')), '/: not compressed');
  check(home.headers.get('x-frame-options') === 'SAMEORIGIN', '/: X-Frame-Options');
  check(home.headers.get('x-content-type-options') === 'nosniff', '/: X-Content-Type-Options');
  check((await get(`${base}/no-such-page-xyz/`)).status === 404, 'missing page is not a 404');
  check((await get(`${base}/no-such-file-xyz.png`)).status === 404, 'missing file is not a 404');
  await expectRedirect(`${base.replace('https:', 'http:')}/`, `${base}/`);
  if (values.www) check((await get(`${values.www}/`)).status === 200, `${values.www}: not 200`);
}

async function againstDist(dist) {
  const files = readdirSync(dist, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => join(entry.parentPath, entry.name).slice(join(dist, '/').length));
  const pages = files
    .filter((file) => file.endsWith('/index.html'))
    .map((file) => file.slice(0, -10));
  const dotted = pages.filter((page) => page.split('/').at(-2).includes('.'));
  const step = Math.max(1, Math.floor(files.length / Number(values.sample)));
  const sample = files.filter((_, index) => index % step === 0);
  // One file of every type, however rare.
  const byType = Object.values(
    Object.fromEntries(files.map((file) => [file.split('.').at(-1), file]))
  );

  await inBatches(new Set([...sample, ...byType]), (file) =>
    expectFile(`/${encodeURI(file.replace(/(^|\/)index\.html$/, '$1'))}`, join(dist, file))
  );
  await inBatches([...dotted, ...pages.slice(0, 10)], async (page) => {
    await expectFile(`/${encodeURI(page)}`, join(dist, page, 'index.html'));
    await expectRedirect(`${base}/${encodeURI(page.slice(0, -1))}`, `${base}/${encodeURI(page)}`);
  });
  const asset = files.find((file) => file.startsWith('_astro/'));
  if (asset) {
    const cache = (await get(`${base}/${asset}`)).headers.get('cache-control') ?? '';
    check(
      cache.includes('max-age=31536000') && cache.includes('immutable'),
      `/${asset}: cache-control "${cache}"`
    );
  }
  console.log(
    `${files.length} files locally, ${sample.length} sampled, ${dotted.length} dotted folders`
  );
}

await basics().catch((error) => check(false, `basics: ${error.message}`));
if (values.dist) await againstDist(values.dist);
failures.slice(0, 30).forEach((failure) => console.error(`FAIL ${failure}`));
console.log(`${base}: ${checks - failures.length}/${checks} checks passed`);
process.exitCode = failures.length ? 1 : 0;
