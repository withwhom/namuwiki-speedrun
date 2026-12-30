import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { isNewer, parseVersion } from '../../extension/lib/version.js';

const readJson = (path) => JSON.parse(readFileSync(new URL(`../../${path}`, import.meta.url)));

test('버전 비교는 숫자로 한다', () => {
  assert.equal(isNewer('0.10.0', '0.9.9'), true);
  assert.equal(isNewer('1.0.0', '0.9.9'), true);
  assert.equal(isNewer('0.3.0', '0.3.0'), false);
  assert.equal(isNewer('0.2.9', '0.3.0'), false);
});

test('형식이 이상한 버전은 무시한다', () => {
  for (const bad of [null, '', '1.0', '1.0.0<b>', 'v1.0.0', '99999.0.0']) {
    assert.equal(parseVersion(bad), null);
    assert.equal(isNewer(bad, '0.1.0'), false);
  }
});

test('manifest와 package.json의 버전이 같다', () => {
  assert.equal(readJson('extension/manifest.json').version, readJson('package.json').version);
});
