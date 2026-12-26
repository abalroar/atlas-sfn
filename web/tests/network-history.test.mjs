import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { branchHistory, branchHistoryQuery } from '../src/territory/last-branch.js';
import { compareCity, historyCsv, lastProvider, groups } from '../src/territory/network-history.js';

const read = async name => JSON.parse(await readFile(new URL('../public/data/territorio/' + name + '.json', import.meta.url)));
const [series, units, places] = await Promise.all(['ultima-agencia', 'historico-unidades', 'places'].map(read));
const data = { ...series, units };
const compare = (from, to = '202611') => places.map(p => compareCity(p, data, data.periods.indexOf(from), data.periods.indexOf(to)));
const counts = (rows, group) => Object.fromEntries(groups[group].parts.map(key => [key, rows.filter(r => r[group] === key).length]));

test('perda de agências e perda de cobertura partem de universos diferentes', () => {
  const rows = compare('201612');
  assert.deepEqual(counts(rows, 'loss'), { postOnly: 644, branchGone: 99 });
  assert.deepEqual(counts(rows, 'fewer'), { branchesLeft: 1710, branchGone: 99, postsLeft: 617, postsUnknown: 0 });
  assert.deepEqual(counts(rows, 'lastAgency'), { branchGone: 99, withPAC: 376, otherPA: 241, postsUnknown: 0 });
  assert.deepEqual(counts(rows, 'empty'), { lost: 743, bothEmpty: 331, unknownStart: 0 });
  assert.deepEqual(counts(rows, 'entry'), { newBranch: 0, newPosts: 39 });
  const only = rows.filter(r => r.loss === 'postOnly');
  assert.ok(only.every(r => data.agencies[r.ibge].slice(3).every(n => n === 0)));
  assert.deepEqual(lastProvider(only), { base: '60746948', name: 'BANCO BRADESCO S.A.', kind: 'PAA', count: 615 });
  assert.deepEqual(counts(compare('202412'), 'loss'), { postOnly: 514, branchGone: 40 });
});

test('o recorte do filme é reproduzível e N/D não entra como zero', () => {
  const rows = compare('201312');
  assert.deepEqual(counts(rows, 'lastAgency'), { branchGone: 128, withPAC: 440, otherPA: 275, postsUnknown: 0 });
  assert.deepEqual(counts(rows, 'empty'), { lost: 128, bothEmpty: 0, unknownStart: 946 });
  assert.equal(rows.filter(r => r.fewer).length, 2577);
  assert.equal(rows.filter(r => r.loss || r.entry).length, 0);
  const early = compare('201312', '201512');
  assert.equal(early.filter(r => r.lastAgency === 'postsUnknown').length, 100);
  assert.ok(early.every(r => r.pb === null && !r.empty));
  const created = rows.find(r => r.ibge === '5101837');
  assert.equal(created.before, null);
  assert.equal(created.after, 0);
  assert.match(historyCsv([created], '201312', '202611'), /"MT";"N\/D";"0";"N\/D";"2"/);
});

test('o link do capítulo abre as mesmas cidades em cada corte e mantém a seleção', () => {
  const { frames } = branchHistory(data, places);
  for (const [i, frame] of frames.entries()) {
    const params = new URLSearchParams(branchHistoryQuery(frames, i));
    assert.equal(params.get('view'), 'rede');
    assert.equal(params.get('de'), '201312');
    assert.equal(params.get('ate'), (i ? frame : frames.at(-1)).period);
    const rows = compare(params.get('de'), params.get('ate')).filter(r => r[params.get('recorte')]);
    assert.deepEqual(rows.map(r => r.ibge), (i ? frame : frames.at(-1)).cities.map(c => c.ibge));
  }
  const params = new URLSearchParams(branchHistoryQuery(frames, 12, { uf: 'BA', ibge: '2904506' }));
  assert.equal(params.get('uf'), 'BA');
  assert.equal(params.get('municipio'), '2904506');
  assert.equal(params.get('ate'), '202512');
});

test('identifica a última observação dentro do intervalo, inclusive após uma reabertura', () => {
  const rows = compare('201612');
  const apora = rows.find(r => r.ibge === '2901908');
  assert.equal(apora.lastBranch.period, '201612');
  assert.equal(apora.last.period, '202012');
  assert.equal(apora.last.units[0][0], '00000000');
  assert.equal(rows.find(r => r.ibge === '2911204').last, null, 'posto voltou em novembro de 2026');
  assert.equal(compare('201612', '202512').find(r => r.ibge === '2911204').last.period, '202412');
  assert.equal(compare('201612', '201912').find(r => r.ibge === '2911204').last.period, '201812');
  assert.equal(compare('202112').find(r => r.ibge === '2901908').last, null);
  const lencois = rows.find(r => r.ibge === '2919306');
  assert.equal(lencois.lastBranch, null);
  assert.equal(lencois.lastAgency, null);
  const csv = historyCsv([apora], '201612', '202611');
  assert.ok(csv.includes('"201612";"00000000, BANCO DO BRASIL S.A., Agência, 1";"202012";"00000000, BANCO DO BRASIL S.A., PAA, 1"'));
});

test('a consulta posterior de correspondentes acompanha só o recorte conferido e os filtros', async () => {
  const { correspondentSnapshot, correspondentCounts } = await import('../src/territory/network-history.js');
  const snapshot = await read('correspondentes');
  const full = { ...data, correspondents: snapshot };
  const rows = compare('201612').filter(r => r.loss);
  assert.equal(correspondentSnapshot(full, '201612', '202611', 'loss'), snapshot);
  assert.equal(correspondentSnapshot(full, '201612', '202512', 'loss'), null);
  assert.equal(correspondentSnapshot(full, '201712', '202611', 'loss'), null);
  assert.equal(correspondentSnapshot(full, '201612', '202611', 'empty'), null);
  assert.equal(correspondentSnapshot(data, '201612', '202611', 'loss'), null);
  assert.equal(correspondentCounts(rows, {towns:{}}), null);
  assert.deepEqual(Object.keys(snapshot.towns).sort(), rows.map(r => r.ibge).sort());
  assert.deepEqual(correspondentCounts(rows, snapshot), {total:743, both:743, located:736});
  const get = row => snapshot.towns[row.ibge];
  assert.equal(rows.reduce((n,r) => n + get(r).records, 0), 7723);
  assert.equal(rows.reduce((n,r) => n + get(r).both, 0), 6876);
  const paa = rows.filter(r => r.loss === 'postOnly' && r.last?.units.length === 1 &&
    r.last.units[0][0] === '60746948' && r.last.units[0][2] === 'PAA');
  assert.equal(paa.filter(r => get(r).banks['60746948']).length, 604);
  assert.equal(snapshot.towns['2511707'].records, 1);
  const ap = rows.filter(r => r.uf === 'AP');
  assert.equal(correspondentCounts(ap, snapshot).located, ap.length - 1);
  const lines = historyCsv(rows, '201612', '202611', snapshot).split('\r\n');
  assert.equal(lines.length, rows.length + 1);
  assert.ok(lines.every(line => line.split('";"').length === 22));
  assert.ok(lines.slice(1).every(line => line.endsWith('"N/D"')));
  const outside = compare('201612').filter(r => r.lastAgency);
  assert.equal(historyCsv(outside, '201612', '202611', snapshot), historyCsv(outside, '201612', '202611'));
  const csv = historyCsv(ap, '201612', '202611', snapshot);
  assert.ok(csv.includes('24/12/2026') && csv.includes('25/12/2026'));
  assert.ok(csv.split('\r\n').find(line => line.includes('Pracuúba')).endsWith('"N/D";"N/D";"N/D"'));
  assert.equal(historyCsv(ap, '201612', '202512', snapshot), historyCsv(ap, '201612', '202512'));
});
