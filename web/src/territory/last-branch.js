import { clamp } from './flight.js';

// Cada posição retrata os mesmos municípios. Reaberturas voltam ao mapa de agências.
export const BRANCH_COLORS = {
  agency: '#1f4e63', cooperative: '#117951', other: '#b34c36', unknown: '#715f83',
};

export function branchStatus(agencies, cooperatives) {
  if (agencies == null) return 'missing';
  if (agencies > 0) return 'agency';
  if (cooperatives == null) return 'unknown';
  return cooperatives > 0 ? 'cooperative' : 'other';
}

// Reserva tempo para ler a posição inicial e o resultado. Os cortes são discretos.
export const branchProgress = (index, count) => .10 + .70 * index / Math.max(1, count - 1);
export function branchIndex(progress, count) {
  return Math.round(clamp((progress - .10) / .70) * (count - 1));
}

// No ano-base ainda não há duas posições distintas. Abre-se então o intervalo completo.
export function branchHistoryQuery(frames, index, scope) {
  const query = new URLSearchParams({
    view: 'rede', recorte: 'lastAgency', de: frames[0].period, ate: (index ? frames[index] : frames.at(-1)).period,
  });
  if (scope?.uf) query.set('uf', scope.uf);
  if (scope?.ibge) query.set('municipio', scope.ibge);
  return '?' + query;
}

export function branchHistory(data, places) {
  const { periods, agencies, cooperatives, posts } = data;
  // Uma referência municipal fixa evita projetar os endereços da rede atual no passado.
  const cohort = places.filter(p => agencies[p.ibge]?.[0] > 0).map(({ ibge, name, uf, lon, lat, visit }) => ({
    ibge, name, uf, coordinates: lon != null && lat != null ? [lon, lat] : visit, counts: agencies[ibge],
  }));
  const states = [...new Set(cohort.map(p => p.uf))].sort();
  const features = cohort.map(({ ibge, coordinates }) => ({
    type: 'Feature', id: +ibge, geometry: { type: 'Point', coordinates }, properties: {},
  }));
  const lastSeen = new Map();
  const frames = periods.map((period, i) => {
    const byState = new Map(states.map(uf => [uf, { uf, lost: 0, cooperative: 0, other: 0, unknown: 0 }]));
    const status = new Map(), cities = [];
    let active = 0, missing = 0, onlyCooperative = 0, withoutPosts = 0;
    for (const city of cohort) {
      const { ibge, uf } = city;
      const pa = posts[ibge]?.[i], pac = cooperatives[ibge]?.[i];
      const kind = branchStatus(agencies[ibge][i], pac);
      status.set(+ibge, kind);
      if (kind === 'agency') { active++; lastSeen.set(ibge, period); continue; }
      if (kind === 'missing') { missing++; continue; }
      const state = byState.get(uf);
      state.lost++;
      state[kind]++;
      if (pa > 0 && pa === pac) onlyCooperative++;
      if (pa === 0) withoutPosts++;
      cities.push({ ...city, kind, lastSeen: lastSeen.get(ibge), pa, pac });
    }
    const ranking = [...byState.values()].sort((a, b) => b.lost - a.lost || a.uf.localeCompare(b.uf));
    const total = field => ranking.reduce((n, s) => n + s[field], 0);
    const available = cohort.some(city => cooperatives[city.ibge]?.[i] != null);
    return {
      period, index: i, status, active, missing, ranking, cities, lost: cities.length,
      cooperative: available ? total('cooperative') : null,
      other: available ? total('other') : null, unknown: total('unknown'),
      onlyCooperative: available ? onlyCooperative : null, withoutPosts: available ? withoutPosts : null,
    };
  });
  return { frames, features, size: cohort.length };
}

// O mapa reserva espaço para o gráfico. Em telas estreitas ele fica abaixo do Brasil.
export function branchLayout(width, height) {
  const stacked = width < 720 && height > width * .73;
  const strip = stacked ? Math.round(Math.min(245, height * .47)) : Math.round(width * .43);
  const margin = Math.round(Math.min(32, width * .05, height * .055));
  return {
    stacked, strip,
    padding: { top: margin, left: margin, bottom: margin + (stacked ? strip : 0), right: margin + (stacked ? 0 : strip) },
  };
}

export function addBranchLayers(map, features) {
  const status = ['coalesce', ['feature-state', 'branch'], 'agency'];
  map.addSource('last-branch', { type: 'geojson', data: { type: 'FeatureCollection', features } });
  // Duas passagens sobre a mesma fonte mantêm as perdas acima dos pontos pequenos.
  for (const lost of [false, true]) {
    const id = lost ? 'branch-lost' : 'branch-active';
    const visible = lost ? ['in', status, ['literal', ['cooperative', 'other', 'unknown']]] : ['==', status, 'agency'];
    const radius = value => ['case', visible, value, 0];
    map.addLayer({ id, type: 'circle', source: 'last-branch', paint: {
      'circle-radius': ['interpolate', ['linear'], ['zoom'], 1, radius(lost ? 1.7 : .85), 4, radius(lost ? 3 : 1.4), 7, radius(lost ? 5 : 2)],
      'circle-color': lost ? ['match', status, 'cooperative', BRANCH_COLORS.cooperative, 'other', BRANCH_COLORS.other, BRANCH_COLORS.unknown] : BRANCH_COLORS.agency,
      'circle-opacity': 0, 'circle-stroke-width': lost ? radius(.65) : 0,
      'circle-stroke-color': '#fffdf7', 'circle-stroke-opacity': 0,
    } });
  }
}

export function paintBranchFrame(map, frame, previous) {
  for (const [id, branch] of frame.status) {
    if (branch !== (previous?.status.get(id) ?? 'agency')) {
      map.setFeatureState({ source: 'last-branch', id }, { branch });
    }
  }
}
