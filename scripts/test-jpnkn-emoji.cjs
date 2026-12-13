const fs = require('node:fs');
const assert = require('node:assert/strict');
const ts = require('typescript');

require.extensions['.ts'] = (module, filename) =>
  module._compile(
    ts.transpileModule(fs.readFileSync(filename, 'utf8'), {
      compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS },
    }).outputText,
    filename,
  );

const { fetchJpnkn, parseDat } = require('../lib/jpnkn-api.ts');

const synthetic = parseDat(
  '名無しさん<><>2026/12/13(日) 12:34:56.78 ID:test<>色&#x1f600; &#52;&#65039;&#8419; &#127752;7�&#8419;<>テスト\n',
);
assert.equal(synthetic.title, 'テスト');
assert.equal(synthetic.posts[0].body, '色😀 4️⃣ 🌈7️⃣');
assert.equal(synthetic.posts[0].time, Date.parse('2026-12-13T12:34:56.780+09:00'));

const invalidDate = parseDat('名無しさん<><>2026/02/30(月) 12:34:56 ID:test<>本文<>テスト\n');
assert.equal('time' in invalidDate.posts[0], false);

async function liveCheck() {
  const thread = await fetchJpnkn('vyoutuber2', '1796725922');
  assert.equal(thread.posts.length, 1001);
  const keycap = thread.posts.find((post) => post.id === 407);
  assert.ok(keycap);
  assert.match(keycap.body, /🌈7️⃣/);
  assert.doesNotMatch(keycap.body, /�/);
  assert.equal(typeof keycap.time, 'number');
  console.log('jpnkn emoji: synthetic + live CP932 DAT checks passed');
}

if (process.argv.includes('--live')) {
  liveCheck().catch((error) => {
    console.error(error);
    process.exitCode = 1;
  });
} else {
  console.log('jpnkn emoji: synthetic checks passed (use --live for the real DAT)');
}

const bytes = Buffer.concat([
  Buffer.from('n<><>date<>&#127752;7'),
  Buffer.from([0xfc, 0xfc]),
  Buffer.from('&#x20e3; &#129668;'),
  Buffer.from([0xfc, 0xfc, 0xfc, 0xfc]),
  Buffer.from('<>test'),
]);
assert.equal(
  parseDat(new TextDecoder('shift_jis').decode(bytes)).posts[0].body,
  '🌈7️⃣ ' + String.fromCodePoint(129668) + '\uFE0F',
);
