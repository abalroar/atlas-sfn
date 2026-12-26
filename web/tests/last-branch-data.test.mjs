import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';

const read = name => readFile(new URL(`../public/data/territorio/${name}.json`, import.meta.url));
const [placesBytes, historyBytes] = await Promise.all(['places', 'ultima-agencia'].map(read));
const places = JSON.parse(placesBytes);
const {periods, agencies, cooperatives, posts, sources} = JSON.parse(historyBytes);

// Cortes do Unicad: agências no perímetro do Atlas, municípios com agência,
// municípios de dez/13 que ficaram sem agência no corte, municípios que entraram,
// postos de atendimento e, dentro desses, postos de cooperativas.
const cuts = [
  ['201312', 22903, 3669,   0,  0],
  ['201412', 23109, 3646,  29,  6],
  ['201512', 22848, 3582, 100, 13],
  ['201612', 22532, 3564, 128, 23, 15331,  4687],
  ['201712', 21048, 3388, 307, 26, 16043,  4935],
  ['201812', 20835, 3347, 350, 28, 16306,  5391],
  ['201912', 19950, 3239, 464, 34, 17669,  6051],
  ['202012', 18670, 3226, 480, 37, 18517,  6486],
  ['202112', 17630, 3147, 566, 44, 19237,  7252],
  ['202212', 17203, 3130, 589, 50, 19939,  8333],
  ['202312', 16724, 3094, 627, 52, 20381,  9048],
  ['202412', 15836, 3007, 716, 54, 21009,  9472],
  ['202512', 14229, 2921, 802, 54, 21350,  9822],
  ['202611', 12707, 2880, 843, 54, 23085, 10028],
];

test('annual observations cover the Atlas geography and distinguish unavailable data from zero', () => {
  assert.deepEqual(periods, cuts.map(([date]) => date));
  const codes = places.map(p => p.ibge).sort();
  assert.equal(new Set(codes).size, 5571);
  for (const [name, data] of Object.entries({agencies, posts, cooperatives})) {
    assert.deepEqual(Object.keys(data).sort(), codes, name);
    for (const code of codes) {
      const values = data[code];
      assert.equal(values.length, periods.length, code);
      periods.forEach((period, i) => {
        const unavailable = (code === '5101837' && period < '202501') || (name !== 'agencies' && period < '201607');
        const value = values[i];
        const key = `${name} ${code} ${period}`;
        if (unavailable) assert.equal(value, null, key);
        else {
          assert.ok(Number.isInteger(value) && value >= 0, key);
          if (name === 'cooperatives') assert.ok(value <= posts[code][i], key);
        }
      });
    }
  }
});

test('all annual cuts reconcile branch totals, municipalities served and both directions of coverage changes', () => {
  const series = Object.values(agencies);
  const sum = (data, i) => Object.values(data).reduce((n, row) => row[i] == null ? n : n + row[i], 0);
  for (const [i, [period, total, served, lost, gained, pa, pac]] of cuts.entries()) {
    assert.equal(sum(agencies, i), total, period);
    assert.equal(series.filter(row => row[i] > 0).length, served, period);
    assert.equal(series.filter(row => row[0] > 0 && row[i] === 0).length, lost, period);
    assert.equal(series.filter(row => row[0] === 0 && row[i] > 0).length, gained, period);
    if (pa != null) {
      assert.equal(sum(posts, i), pa, period);
      assert.equal(sum(cooperatives, i), pac, period);
    }
  }
  assert.equal(series.filter(row => row[0] > row.at(-1) && row.at(-1) > 0).length, 1734);
});

test('source receipts bind all annual observations to Unicad and the same geography as the map', () => {
  assert.equal(sources.placesSha256, createHash('sha256').update(placesBytes).digest('hex'));
  for (const [period, total, , , , pa, pac] of cuts) {
    for (const [kind, expected] of [['agencias', total], ['postos', pa]]) {
      const receipt = sources[kind][period];
      if (expected == null) { assert.equal(receipt, undefined); continue; }
      assert.equal(receipt.selected, expected);
      if (kind === 'postos') assert.equal(receipt.cooperative, pac);
      assert.equal(receipt.position.slice(0, 7).replace('-', ''), period);
      assert.equal(receipt.url, `https://www.bcb.gov.br/content/estabilidadefinanceira/agenciasconsorcio/${kind}/${period}${kind.toUpperCase()}.zip`);
      assert.match(receipt.sha256, /^[a-f0-9]{64}$/);
    }
  }
  assert.equal(sources.agencias['202611'].position, '2026-11-30');
  assert.equal(sources.postos['202611'].position, '2026-11-30');
});

test('November 2026 losses by UF reconcile to 843 municipalities, 440 with a cooperative post, 128 without any PA', () => {
  // Os totais de referência vêm dos arquivos de 30/11, em separado da rede geocodificada de 05/11.
  const byUF = {};
  let onlyCooperatives = 0;
  for (const {uf, ibge} of places) {
    const counts = byUF[uf] ??= [0, 0, 0];
    const row = agencies[ibge];
    if (!(row[0] > 0 && row.at(-1) === 0)) continue;
    const pa = posts[ibge].at(-1), pac = cooperatives[ibge].at(-1);
    counts[0]++;
    if (pac > 0) counts[1]++;
    if (pa === 0) counts[2]++;
    if (pac > 0 && pac === pa) onlyCooperatives++;
  }
  assert.deepEqual(byUF, {
    AC: [1, 0, 0], AL: [20, 0, 3], AM: [2, 0, 2], AP: [2, 1, 1], BA: [88, 17, 24],
    CE: [34, 0, 4], DF: [0, 0, 0], ES: [10, 9, 0], GO: [26, 17, 5], MA: [41, 2, 14],
    MG: [136, 128, 3], MS: [12, 11, 0], MT: [16, 16, 0], PA: [0, 0, 0], PB: [30, 3, 4],
    PE: [41, 4, 6], PI: [10, 0, 0], PR: [70, 66, 2], RJ: [1, 0, 0], RN: [16, 1, 1],
    RO: [11, 11, 0], RR: [3, 0, 2], RS: [15, 15, 0], SC: [69, 69, 0], SE: [4, 0, 1],
    SP: [175, 67, 56], TO: [10, 3, 0],
  });
  assert.equal(onlyCooperatives, 188);
});

test('individual series retain reopenings, intermittent service and local differences within Bahia', () => {
  assert.deepEqual(agencies['2919306'], [1,1,1,1,0,0,1,1,1,1,1,1,1,1], 'Lençóis');
  assert.deepEqual(agencies['3116159'], [0,1,1,1,1,1,1,1,0,0,0,0,0,0], 'Chapada Gaúcha');
  const snapshot = code => [agencies[code][0], agencies[code].at(-1), posts[code].at(-1), cooperatives[code].at(-1)];
  assert.deepEqual(snapshot('2904506'), [2,0,1,1], 'Brotas de Macaúbas');
  assert.deepEqual(snapshot('2901908'), [1,0,0,0], 'Aporá');
  assert.deepEqual(snapshot('2931400'), [1,0,0,0], 'Teodoro Sampaio');
});
