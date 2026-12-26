import React, { memo, useMemo, useState } from 'react';
import { geoMercator, geoPath, geoTransform } from 'd3-geo';
import { parts, partLabel, number } from './network-history.js';

// As duas malhas já vêm simplificadas em lon/lat. Projetar vértice a vértice
// mantém a mesma fronteira entre municípios sem depender da orientação dos anéis.
function paths(municipalities, states) {
  const project = geoMercator().scale(1000).center([-54, -15]).translate([400, 400]);
  const path = geoPath(geoTransform({ point(lon, lat) { this.stream.point(...project([lon, lat])); } })).digits(2);
  const cities = municipalities.features.map(f => ({ code: f.properties.codarea, d: path(f), center: path.centroid(f) }));
  const outlines = states.features.map(f => ({ uf: f.properties.uf, d: path(f) }));
  return { cities, outlines, path };
}

const Layer = memo(function Layer({ map, byCode, group, uf, part, selected }) {
  const visible = r => r[group] && (!part || part === r[group]);
  return <>
    {!uf && map.outlines.map(s => <path key={s.uf} d={s.d} fill="#dde1d9" />)}
    {map.cities.map(({ code, d }) => {
      const r = byCode.get(code);
      if (!r) return null;
      const color = selected ? (selected.code === code ? '#256379' : null) : visible(r) && parts[r[group]][1];
      const missing = r.after == null || (group !== 'empty' && r.before == null);
      return <path key={code} data-ibge={code} d={d} fill={color || (missing ? '#93879a' : '#dde1d9')}
        stroke={color || (uf ? '#f3f2ec' : '#dde1d9')} strokeWidth={uf ? .55 : .35} />;
    })}
    <g pointerEvents="none" fill="none" stroke="#f3f2ec" strokeWidth="1.25">
      {!uf && map.outlines.map(s => <path key={s.uf} d={s.d} />)}
    </g>
    {selected && <path pointerEvents="none" d={selected.d} stroke="#16323f" strokeWidth="2" fill="none" />}
  </>;
});

export default function HistoryMap({ data, rows, group, uf, part, city, onChoose }) {
  const map = useMemo(() => paths(data.municipalities, data.states), [data]);
  const byCode = useMemo(() => new Map(rows.map(r => [r.ibge, r])), [rows]);
  const [hover, setHover] = useState(null);
  const selected = city && map.cities.find(c => c.code === city.ibge);
  const box = useMemo(() => {
    const features = data.municipalities.features.filter(f => byCode.has(f.properties.codarea));
    const [[x, y], [right, bottom]] = map.path.bounds({ type: 'FeatureCollection', features });
    const w = right - x, h = bottom - y, pad = Math.max(w, h) * .018;
    return [x - pad, y - pad, w + 2 * pad, h + 2 * pad];
  }, [map, byCode, data]);
  const [x, y] = selected?.center ?? [];
  const radius = Math.max(box[2], box[3]) * .016;
  const over = hover && byCode.get(hover.code);
  function point(e) {
    const code = e.target.dataset.ibge;
    if (code === hover?.code) return;
    if (!code) return setHover(null);
    const bounds = e.currentTarget.getBoundingClientRect();
    setHover({ code, x: (e.clientX - bounds.left) / bounds.width, y: (e.clientY - bounds.top) / bounds.height });
  }
  return <div className="nh-map">
    <svg viewBox={box.join(' ')} aria-label={'Mapa municipal · ' + (uf || 'Brasil')} role="img"
      onPointerMove={e => { if (e.pointerType === 'mouse') point(e); }} onPointerLeave={() => setHover(null)}
      onClick={e => { const row = byCode.get(e.target.dataset.ibge); if (row) { setHover(null); onChoose(row); } }}>
      <Layer {...{ map, byCode, group, uf, part, selected }} />
      {selected && <g pointerEvents="none" transform={`translate(${x},${y})`} fill="none">
        <circle r={radius} stroke="#fffdf7" strokeWidth="5" />
        <circle r={radius} stroke="#16323f" strokeWidth="2.5" />
      </g>}
    </svg>
    {over && <div className="nh-tip" style={{ left: Math.max(0, Math.min(hover.x, 1)) * 100 + '%',
      top: hover.y * 100 + '%', transform: 'translate(' + (hover.x > .5 ? 'calc(-100% - 12px)' : '12px') + ',' + (hover.y > .6 ? '-100%' : '0') + ')' }}>
      <b>{over.name} · {over.uf}</b>
      {over[group] && <span>{partLabel(group, over[group])}</span>}
      <span>Agências {number(over.before)} → {number(over.after)}</span>
      <span>Postos {number(over.pa)} → {number(over.pb)}</span>
    </div>}
  </div>;
}
