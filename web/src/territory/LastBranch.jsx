import React, { memo, useEffect, useMemo, useRef, useState } from 'react';
import { Marker } from 'maplibre-gl';
import { monthLabel } from '../atlas-data.js';
import { BASE } from '../data.js';
import { branchHistoryQuery, branchLayout, BRANCH_COLORS } from './last-branch.js';
import './last-branch.css';

const number = n => n == null ? 'N/D' : n.toLocaleString('pt-BR');
const date = period => monthLabel(period.slice(0, 4) + '-' + period.slice(4));
const normalize = text => text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().trim();
const marker = kind => <i aria-hidden="true" style={{ backgroundColor: BRANCH_COLORS[kind] }} />;

export function BranchCaption({ history, index, scope, onSeek, onPause }) {
  const { frames, size } = history;
  const frame = frames[index], first = date(frames[0].period), last = date(frames.at(-1).period);
  return <div className="branch-caption">
    <div className="branch-title">
      <h2>A última agência</h2>
      <div className="branch-time">
        <time>{date(frame.period)}</time>
        <input type="range" min="0" max={frames.length - 1} value={index}
          aria-label="Ano da rede de agências" aria-valuetext={date(frame.period)}
          onPointerDown={onPause} onKeyDown={onPause} onChange={e => onSeek(Number(e.target.value))} />
      </div>
    </div>
    <div className="branch-note">
      <p>{index ? <>Dos {number(size)} municípios com agência em {first}, <b>{marker('agency')}{number(frame.active)}</b> têm ao menos uma.</> :
        <>As barras mostram quantos municípios do grupo de {first} ficaram sem agência.</>}</p>
      <p className="src">BCB · Unicad, {first} a {last}.{' '}
        <a className="branch-history" href={BASE + branchHistoryQuery(frames, index, scope)}>Histórico municipal →</a>
      </p>
    </div>
  </div>;
}

function StateBars({ history, frame, shapes, onChoose }) {
  // Uma escala para todo o percurso. No ano-base, as UFs começam na ordem do último corte.
  const ranking = frame.lost ? frame.ranking : history.frames.at(-1).ranking;
  const max = Math.max(1, ...history.frames.map(f => f.ranking[0].lost));
  return <div className="branch-bars" role="group" aria-label="Municípios que perderam a última agência, por UF">
    {ranking.slice(0, 10).map(({ uf }, i) => {
      const state = frame.ranking.find(s => s.uf === uf), shape = shapes[uf];
      const text = uf + ' · ' + number(state.lost) + ' sem agência · ' + (frame.cooperative == null ? 'postos de cooperativas N/D' : number(state.cooperative) + ' com posto de cooperativa');
      return <button key={uf} className="branch-bar" disabled={!state.lost} aria-label={text} title={text}
        style={{ '--rank': i }} onClick={() => onChoose(uf)}>
        <span className="branch-height" style={{height: (state.lost / max * 100) + '%'}}>
          <span className="branch-head">
            {frame.lost > 0 && <b>{number(state.lost)}</b>}
            {shape && <svg viewBox="-15 -15 30 30" aria-hidden="true">
              <path d={shape.d} transform={`translate(${-shape.cx} ${-shape.cy})`} />
            </svg>}
          </span>
          {['cooperative', 'other', 'unknown'].map(kind => <span key={kind} style={{
            height: (state.lost ? 100 * state[kind] / state.lost : 0) + '%', backgroundColor: BRANCH_COLORS[kind],
          }} />)}
        </span>
        <span className="branch-uf">{uf}</span>
      </button>;
    })}
  </div>;
}

function CityList({ frame, initial, map, onBack, onScope }) {
  const [uf, setUf] = useState(initial.uf), [query, setQuery] = useState(initial.name ?? '');
  const [focus, setFocus] = useState(initial.ibge ? initial : null);
  const cities = useMemo(() => {
    const q = normalize(query);
    return frame.cities.filter(c => (!uf || c.uf === uf) && normalize(c.name + ' ' + c.uf).includes(q))
      .sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));
  }, [frame, uf, query]);
  const selected = cities.find(c => c.ibge === focus?.ibge);
  const inService = focus && (!uf || focus.uf === uf) && normalize(focus.name + ' ' + focus.uf).includes(normalize(query))
    && focus.counts[frame.index] > 0;
  const pinned = inService ? focus : selected;
  const ibge = pinned?.ibge;
  useEffect(() => {
    onScope({ uf, ibge });
    return () => onScope(null);
  }, [uf, ibge, onScope]);
  useEffect(() => {
    if (!map || !pinned) return;
    const ring = document.createElement('div');
    ring.className = 'branch-ring';
    const pin = new Marker({ element: ring }).setLngLat(pinned.coordinates).addTo(map);
    return () => pin.remove();
  }, [map, pinned]);
  return <div className="branch-cities" onKeyDown={e => { if (e.key === 'Escape') onBack(); }}>
    <div className="branch-row">
      <button className="branch-link" onClick={onBack}>← Voltar ao gráfico</button>
      <span>{number(cities.length)} {cities.length === 1 ? 'município' : 'municípios'}</span>
    </div>
    <div className="branch-fields">
      <input type="search" aria-label="Filtrar municípios sem agência" placeholder="Buscar município" value={query} onChange={e => setQuery(e.target.value)} />
      <select aria-label="Filtrar por UF" value={uf} onChange={e => setUf(e.target.value)}>
        <option value="">Brasil</option>
        {frame.ranking.map(s => s.uf).sort().map(code => <option key={code}>{code}</option>)}
      </select>
    </div>
    <div className="branch-list-head"><span>Sem agência · {date(frame.period)}</span><span>Postos</span><span>De coop.</span></div>
    <div className="branch-list" key={frame.period + uf + query}>
      {inService && <p>{marker('agency')}{focus.name} · {focus.uf} tinha {focus.counts[frame.index]} {focus.counts[frame.index] === 1 ? 'agência' : 'agências'} em {date(frame.period)}.</p>}
      {cities.map(city => <button className="branch-city" key={city.ibge} aria-pressed={selected === city}
        onClick={() => setFocus(selected === city ? null : city)}>
        <span>{marker(city.kind)}{city.name} · {city.uf}</span><span>{number(city.pa)}</span><span>{number(city.pac)}</span>
        {selected === city && <small>{city.counts[0]} {city.counts[0] === 1 ? 'agência' : 'agências'} em dez/2013 · Último registro com agência em {date(city.lastSeen)}</small>}
      </button>)}
      {!cities.length && !inService && <p>Nenhum município nesse recorte.</p>}
    </div>
  </div>;
}

export const LastBranch = memo(function LastBranch({ history, index, shapes, map, playing, onPause, onScope }) {
  const container = useRef(null);
  const [layout, setLayout] = useState(null), [list, setList] = useState(null);
  useEffect(() => {
    const observer = new ResizeObserver(([entry]) => {
      const { width, height } = entry.contentRect;
      setLayout(branchLayout(width, height));
    });
    observer.observe(container.current);
    return () => observer.disconnect();
  }, []);
  useEffect(() => { if (playing) setList(null); }, [playing]);
  const frame = history.frames[index];
  useEffect(() => {
    if (!map || !frame.lost) return;
    function inspect(e) {
      const { x, y } = e.point;
      const hits = map.queryRenderedFeatures([[x - 4, y - 4], [x + 4, y + 4]], { layers: ['branch-lost'] });
      let closest = null, distance = Infinity;
      for (const hit of hits) {
        const city = frame.cities.find(c => +c.ibge === hit.id);
        if (!city) continue;
        const point = map.project(city.coordinates);
        const d = Math.hypot(point.x - x, point.y - y);
        if (d < distance) { closest = city; distance = d; }
      }
      if (closest) { onPause(); setList(closest); }
    }
    map.on('click', inspect);
    return () => map.off('click', inspect);
  }, [frame, map, onPause]);
  function choose(uf) { onPause(); setList({ uf }); }
  return <section ref={container} className={'branch-scene' + (layout?.stacked ? ' stacked' : '')}
    aria-label="Evolução da rede municipal" style={{'--strip': (layout?.strip ?? 0) + 'px'}}>
    {layout && <div className="branch-paper">
      {list != null ? <CityList key={list.ibge ?? list.uf} frame={frame} initial={list} map={map} onScope={onScope} onBack={() => setList(null)} /> :
        <div className="branch-summary">
          <div className="branch-row">
            <div className="branch-total"><strong>{number(index ? frame.lost : history.size)}</strong>
              <span>{index ? <><span className="branch-noun">municípios </span>ficaram sem agência</> : 'municípios com agência'}</span></div>
            {frame.lost > 0 && <button className="branch-link" onClick={() => choose('')}>Ver lista →</button>}
          </div>
          <div className="branch-key">
            {frame.cooperative == null ? <span>{marker(index ? 'unknown' : 'agency')}{index ? 'Postos de cooperativas · N/D antes de 2016' : 'Cada ponto representa um município.'}</span> : <>
              <span>{marker('cooperative')}<b>{number(frame.cooperative)}</b> com posto cooperativo</span>
              <span>{marker('other')}<b>{number(frame.other)}</b> sem posto cooperativo</span>
            </>}
          </div>
          <StateBars history={history} frame={frame} shapes={shapes} onChoose={choose} />
          <div className="branch-detail">
            {frame.onlyCooperative == null ? 'Quando um município volta a ter agência, ele sai da contagem.' :
              <>Em <b>{number(frame.onlyCooperative)}</b> municípios, todos os postos são de cooperativas. Outros <b>{number(frame.withoutPosts)}</b> estão sem posto de atendimento.</>}
          </div>
        </div>}
    </div>}
  </section>;
});
