import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import {
  addBranchLayers, branchHistory, branchIndex, branchLayout, branchProgress, branchStatus, paintBranchFrame,
} from '../src/territory/last-branch.js';

const read = async name => JSON.parse(await readFile(new URL(`../public/data/territorio/${name}.json`, import.meta.url)));
const history = branchHistory(await read('ultima-agencia'), await read('places'));
const { frames, features, size } = history;
const last = frames.at(-1);

test('slider and film agree on every cut, including the time reserved for the first and last frames', () => {
  const count = frames.length;
  assert.equal(branchIndex(0, count), 0);
  assert.equal(branchIndex(1, count), count - 1);
  for (let i = 0; i < count; i++) assert.equal(branchIndex(branchProgress(i, count), count), i);
});

test('a single municipal point per original member drives both the map and the state ranking', () => {
  assert.equal(size, 3669);
  assert.equal(features.length, size);
  assert.equal(new Set(features.map(f => f.id)).size, size);
  assert.ok(features.every(f => f.geometry.coordinates.every(Number.isFinite)));
  for (const f of frames) {
    assert.equal(f.active + f.lost + f.missing, size);
    assert.equal(f.missing, 0);
    assert.equal(f.ranking.reduce((n, s) => n + s.lost, 0), f.lost);
    assert.ok(f.ranking.every(s => s.lost === s.cooperative + s.other + s.unknown));
    assert.ok(f.cities.every(c => f.status.get(+c.ibge) === c.kind && c.lastSeen < f.period));
    assert.ok(!f.status.has(3116159), 'Chapada Gaúcha had no branch at the baseline');
  }
  assert.deepEqual([last.active, last.lost, last.cooperative, last.other, last.onlyCooperative, last.withoutPosts],
    [2826, 843, 440, 403, 188, 128]);
  assert.deepEqual(last.ranking[0], { uf: 'SP', lost: 175, cooperative: 67, other: 108, unknown: 0 });
  assert.equal(last.cities.find(c => c.ibge === '2904506').lastSeen, '201812');
});

test('missing data, historical lack of PAC coverage and confirmed zeros have distinct states', () => {
  assert.equal(branchStatus(null, 1), 'missing');
  assert.equal(branchStatus(0, null), 'unknown');
  assert.equal(branchStatus(0, 0), 'other');
  assert.equal(frames[2].unknown, 100);
  assert.equal(frames[2].cooperative, null);
  assert.equal(frames[2].onlyCooperative, null);
  assert.equal(frames[2].withoutPosts, null);
  assert.equal(frames[3].cooperative, 42);
});

test('seeking in either direction repaints only changed points and restores reopened branches', () => {
  const layers = [], painted = new Map();
  const map = {
    addSource(name, source) { assert.equal(name, 'last-branch'); assert.equal(source.data.features, features); },
    addLayer(layer) { layers.push(layer.id); },
    setFeatureState({ source, id }, { branch }) { assert.equal(source, 'last-branch'); painted.set(id, branch); },
  };
  addBranchLayers(map, features);
  assert.deepEqual(layers, ['branch-active', 'branch-lost']);
  paintBranchFrame(map, last);
  assert.equal(painted.size, 843);
  painted.clear();
  paintBranchFrame(map, last, last);
  assert.equal(painted.size, 0);
  paintBranchFrame(map, frames[5], last);
  assert.equal(painted.get(2919306), 'other', 'Lençóis in 2018');
  painted.clear();
  paintBranchFrame(map, frames[6], frames[5]);
  assert.equal(painted.get(2919306), 'agency', 'Lençóis in 2019');
});

test('the camera reserves the chart area below or beside the map', () => {
  for (const [w, h, stacked] of [[284, 304, true], [354, 580, true], [808, 216, false], [1204, 472, false]]) {
    const layout = branchLayout(w, h);
    assert.equal(layout.stacked, stacked);
    const { top, left, bottom, right } = layout.padding;
    assert.equal(bottom - top, stacked ? layout.strip : 0);
    assert.equal(right - left, stacked ? 0 : layout.strip);
    assert.ok(w > left + right && h > top + bottom);
  }
});
