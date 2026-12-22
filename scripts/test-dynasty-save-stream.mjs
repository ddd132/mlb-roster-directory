import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { gzipSync, gunzipSync } from 'node:zlib';
const src = readFileSync(new URL('../docs/dynasty/progress-store.js', import.meta.url), 'utf8');
const factory = new Function('CompressionStream', src.replace('return { portable,', 'return { pack, unpack, portable,') + ';return DynastyStore;');
const world = { v: 6, me: 'OAK', year: 2027, nested: { text: '台灣𠮷 "},[\\', n: [0, false, null] },
  ps: Array.from({ length: 1025 }, (_, id) => ({ id, notes: ['"\\', 'a,b'] })),
  archive: { 1995: JSON.stringify({ games: ['{],}', '𠮷'] }), 1996: '長'.repeat(1600000) } };
const expected = JSON.stringify(world);
for (const codec of [CompressionStream, undefined]) {
  const s = factory(codec);
  const { file, zip } = await s.portable(world);
  assert.equal(zip, !!codec);
  const bytes = Buffer.from(await file.arrayBuffer());
  assert.equal((zip ? gunzipSync(bytes) : bytes).toString(), expected);
  assert.deepEqual(await s.readFile(file), world);
  const { manifest, parts } = await s.pack(world);
  assert.deepEqual(await s.unpack(manifest, [], async offset => parts.slice(offset, offset + 8)), world);
  await assert.rejects(s.unpack(manifest, parts.slice(1)));
  console.log('PASS portable and local, missing parts, gzip=' + zip);
}
const s = factory(CompressionStream);
const sample = { archive: {}, ps: [], ...world.nested, year: 2027 };
const raw = Buffer.from(JSON.stringify(sample, null, 2));
const split = new Blob([raw]);
split.stream = () => new ReadableStream({ start(c) { for (const byte of raw) c.enqueue(Uint8Array.of(byte)); c.close(); } });
assert.deepEqual(await s.readFile(split), sample);
assert.deepEqual(await s.readFile(new Blob([gzipSync(raw)])), sample);
assert.deepEqual(await s.unpack({json: expected}), world);
for (const bad of ['{"ps":[1,]}', '{"ps":[]', '{"archive":{},}', '{}{}', gzipSync(raw).subarray(0,-3)])
  await assert.rejects(s.readFile(new Blob([bad])));
console.log('PASS legacy saves, one-byte chunks, invalid JSON and truncated gzip');
