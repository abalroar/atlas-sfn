import { monthLabel } from '../atlas-data.js';

export const dateLabel = period => monthLabel(period.slice(0, 4) + '-' + period.slice(4));
export const number = n => n == null ? 'N/D' : n.toLocaleString('pt-BR');
export const normalize = text => text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().trim();
export const firstPA = '201612';
export const source = 'https://www.bcb.gov.br/estabilidadefinanceira/agencias-postos-filiais';

// O primeiro grupo mede a saída de toda a rede. O segundo mede a redução
// líquida de agências. Há interseção entre os grupos, nunca entre suas cores.
export const groups = {
  loss: { title: 'Ficaram sem agência nem posto', parts: ['postOnly', 'branchGone'] },
  fewer: { title: 'Perderam agências', parts: ['branchGone', 'postsLeft', 'branchesLeft', 'postsUnknown'] },
  lastAgency: { title: 'Perderam a última agência', parts: ['branchGone', 'withPAC', 'otherPA', 'postsUnknown'] },
  empty: { title: 'Sem agência nem posto no fim', parts: ['lost', 'bothEmpty', 'unknownStart'] },
  entry: { title: 'Passaram a ter agência ou posto', parts: ['newBranch', 'newPosts'] },
};
const red = '#a33e2b', rust = '#d68049', blue = '#256379', teal = '#538f87';
export const parts = {
  postOnly: ['Tinham só postos', rust],
  branchGone: ['Tinham agência', red],
  postsLeft: ['Ficaram só com postos', rust],
  withPAC: ['Com posto de cooperativa', '#117951'],
  otherPA: ['Com postos, sem cooperativa', blue],
  branchesLeft: ['Ainda têm agência', blue],
  postsUnknown: ['Perderam a última · postos N/D', '#846482'],
  lost: ['Tinham agência ou posto', red],
  bothEmpty: ['Sem ambos nas duas datas', '#a08c65'],
  unknownStart: ['Situação inicial N/D', '#846482'],
  newBranch: ['Com agência no fim', blue],
  newPosts: ['Só com postos no fim', teal],
};

export function partLabel(group, part) {
  return group !== 'loss' && part === 'branchGone' ? 'Ficaram sem agência nem posto' : parts[part][0];
}

export const needsPosts = group => group !== 'fewer' && group !== 'lastAgency';

function lastSeen(ibge, values, periods, unitsByPeriod, start, end) {
  if (values[end] !== 0) return null;
  for (let i = end - 1; i >= start; i--) {
    if (!(values[i] > 0)) continue;
    const period = periods[i], units = unitsByPeriod[period]?.[ibge];
    if (!units?.length || units.reduce((n, unit) => n + unit[3], 0) !== values[i]) {
      throw Error('O detalhe das unidades diverge da série municipal.');
    }
    return { period, units };
  }
  return null;
}

export function compareCity(city, data, start, end) {
  const { ibge } = city;
  const a = data.agencies[ibge], p = data.posts[ibge], c = data.cooperatives[ibge];
  const before = a[start], after = a[end], pa = p[start], pb = p[end];
  const empty = after === 0 && pb === 0;
  const comparable = [before, after, pa, pb].every(n => n != null);
  const served = before > 0 || pa > 0;
  const loss = comparable && served && empty;
  const fewer = before != null && after != null && after < before;
  const last = lastSeen(ibge, p, data.periods, data.units.posts, start, end);
  const lastBranch = lastSeen(ibge, a, data.periods, data.units.agencies, start, end);
  return {
    ibge, name: city.name, uf: city.uf, before, after, pa, pb, ca: c[start], cb: c[end], last, lastBranch,
    loss: loss ? (before > 0 ? 'branchGone' : 'postOnly') : null,
    fewer: !fewer ? null : after > 0 ? 'branchesLeft' : pb == null ? 'postsUnknown' : pb > 0 ? 'postsLeft' : 'branchGone',
    lastAgency: !(fewer && after === 0) ? null : pb == null ? 'postsUnknown' : pb === 0 ? 'branchGone' : c[end] > 0 ? 'withPAC' : 'otherPA',
    // Uma agência comprova atendimento inicial mesmo antes da série de postos.
    empty: !empty ? null : served ? 'lost' : comparable ? 'bothEmpty' : 'unknownStart',
    entry: comparable && !served && !empty ? (after > 0 ? 'newBranch' : 'newPosts') : null,
  };
}

export function lastProvider(rows) {
  // Somente onde todos os postos da última posição eram do mesmo tipo e instituição.
  const counts = new Map();
  for (const row of rows) {
    if (row.last?.units.length !== 1) continue;
    const [base, name, kind] = row.last.units[0], key = base + kind;
    const group = counts.get(key) ?? { base, name, kind, count: 0 };
    group.count++;
    counts.set(key, group);
  }
  return [...counts.values()].sort((a, b) => b.count - a.count)[0];
}

// A posição dos correspondentes é posterior ao período da rede. Só complementa o recorte de perda.
export function correspondentSnapshot(data, from, to, group) {
  const snapshot = data.correspondents;
  return group === 'loss' && from === snapshot?.from && to === snapshot.to ? snapshot : null;
}

export function correspondentCounts(rows, snapshot) {
  if (!snapshot || !rows.length) return null;
  const towns = rows.map(r => snapshot.towns[r.ibge]);
  if (towns.some(t => t?.both == null || !Array.isArray(t.addresses))) return null;
  return { total: towns.length, both: towns.filter(t => t.both > 0).length,
    located: towns.filter(t => t.addresses.length > 0).length };
}

export function historyCsv(rows, from, to, snapshot) {
  const endpoints = ['Agências', 'Postos', 'Dos quais PAC'].flatMap(item => [item + ' ' + from, item + ' ' + to]);
  const details = ['Agências', 'Postos'].flatMap(name => [name + ' · última posição antes de zerar no período',
    name + ' nessa posição (CNPJ base, instituição, tipo, quantidade)']);
  const columns = ['Código IBGE', 'Município', 'UF', ...endpoints, ...details, 'Fonte'];
  const include = snapshot && from === snapshot.from && to === snapshot.to && rows.length > 0 && rows.every(r => r.loss);
  if (include) columns.push('Registros de correspondentes em ' + snapshot.position, 'Empresas (CNPJ base)',
    'Registros com movimentação de conta e pagamentos (II e III)', 'Instituições contratantes (CNPJ base, nome)',
    'Fonte dos correspondentes', 'Endereço compatível no município · instituição ou canal em ' + snapshot.checked,
    'Fonte do endereço', 'Atendimento presencial efetivo');
  function extra(row) {
    if (!include) return [];
    const town = snapshot.towns[row.ibge], addresses = town?.addresses ?? [];
    const sources = addresses.map(name => snapshot.locations[name] ?? snapshot.locations.Caixa);
    return [town?.records, town?.companies, town?.both,
      town && Object.entries(town.banks).map(bank => bank.join(', ')).join(' | '), snapshot.source,
      addresses.join(' | ') || null, sources.join(' | ') || null, null];
  }
  const quote = value => '"' + String(value ?? 'N/D').replaceAll('"', '""') + '"';
  return '\ufeff' + [columns, ...rows.map(r => [r.ibge, r.name, r.uf, r.before, r.after, r.pa, r.pb, r.ca, r.cb,
    ...[r.lastBranch, r.last].flatMap(last => [last?.period, last?.units.map(unit => unit.join(', ')).join(' | ')]),
    'BCB · Unicad · ' + source, ...extra(r)])]
    .map(line => line.map(quote).join(';')).join('\r\n');
}
