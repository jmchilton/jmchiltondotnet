// Runs the CloudFront function embedded in static-site.yml.
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';

const template = readFileSync(new URL('./static-site.yml', import.meta.url), 'utf8');
const block = template.match(/FunctionCode: \|\n((?: {8}.*\n|\n)+)/)[1];
const handler = vm.runInNewContext(`${block}\nhandler`);
const run = (uri, querystring = {}) => handler({ request: { uri, querystring } });
const location = (...args) => {
  const result = run(...args);
  assert.equal(result.statusCode, 301);
  return result.headers.location.value;
};

test('folders serve index.html', () => {
  assert.equal(run('/').uri, '/index.html');
  assert.equal(run('/slides/').uri, '/slides/index.html');
  assert.equal(run('/branches/foo_26.1/').uri, '/branches/foo_26.1/index.html');
});

test('files pass through', () => {
  for (const uri of [
    '/resume.pdf',
    '/pagefind/wasm.en.pagefind',
    '/a/en_04.pf_fragment',
    '/f.woff2',
  ])
    assert.equal(run(uri).uri, uri);
});

test('folders without a slash redirect, including version-like names', () => {
  assert.equal(location('/slides'), '/slides/');
  assert.equal(location('/branches/foo_26.1'), '/branches/foo_26.1/');
});

test('redirects keep the query string', () => {
  assert.equal(
    location('/s', {
      a: { value: '1' },
      b: { value: '2', multiValue: [{ value: '2' }, { value: '3' }] },
      c: { value: '' },
    }),
    '/s/?a=1&b=2&b=3&c'
  );
});

test('redirects stay on this site', () => {
  assert.equal(location('//evil'), '/evil/');
  assert.equal(location('/\\evil'), '/evil/');
});
