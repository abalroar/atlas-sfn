import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Search, ChevronLeft, ChevronRight, X } from 'lucide-react';
import { BASE, download } from '../data.js';
import HistoryMap from './HistoryMap.jsx';
import { compareCity, correspondentCounts, correspondentSnapshot, dateLabel, firstPA, groups, historyCsv, lastProvider, needsPosts, normalize, number, partLabel, parts, source } from './network-history.js';
import './network-history.css';

const paths = ['territorio/ultima-agencia.json', 'territorio/historico-unidades.json', 'territorio/places.json',
  'territorio/municipalities.json', 'bank-network-ufs.geojson'];
const options = periods => periods.map(p => <option key={p} value={p}>{dateLabel(p)}</option>);
const dot = key => <i aria-hidden="true" style={{ background: parts[key][1] }} />;
const amount = n => number(n) + (n === 1 ? ' município' : ' municípios');
const unitName = ([id, name]) => ({
  '60746948': 'Bradesco', '00000000': 'Banco do Brasil', '00360305': 'Caixa', '90400888': 'Santander',
  '60701190': 'Itaú Unibanco', '13009717': 'Banese', '92702067': 'Banrisul', '28127603': 'Banestes',
})[id] ?? name;
const unitText = units => units.map(unit => {
  const label = unit[2] === 'Agência' ? (unit[3] === 1 ? 'agência' : 'agências') : unit[2];
  return unitName(unit) + ' · ' + unit[3] + ' ' + label;
}).join(', ');
function LastUnits({ city }) {
  if (!city.lastBranch && !city.last) return null;
  return [city.lastBranch, city.last].map((last, i) => last &&
    <span key={i} className="nh-last">{dateLabel(last.period)} · {unitText(last.units)}</span>);
}
const rank = new Intl.Collator('pt-BR');

function CitySearch({ places, onChoose }) {
  const [query, setQuery] = useState(''), [index, setIndex] = useState(0);
  const q = normalize(query);
  const matches = q ? places.filter(p => p.search.includes(q)).sort((a, b) =>
    Number(b.search.startsWith(q)) - Number(a.search.startsWith(q))).slice(0, 7) : [];
  function choose(city) { setQuery(''); document.activeElement?.blur(); onChoose(city); }
  return <div className="nh-search" onBlur={e => { if (!e.currentTarget.contains(e.relatedTarget)) setQuery(''); }}>
    <Search size={17} aria-hidden="true"/>
    <input type="search" role="combobox" aria-label="Buscar município ou código IBGE" placeholder="Buscar município ou código IBGE"
      autoComplete="off" aria-expanded={!!q} aria-autocomplete="list" aria-controls="nh-results"
      aria-activedescendant={matches[index] ? 'nh-' + matches[index].ibge : undefined}
      value={query} onChange={e => { setQuery(e.target.value); setIndex(0); }}
      onKeyDown={e => {
        if (e.key === 'Escape') setQuery('');
        if (!matches.length) return;
        if (e.key === 'Enter') choose(matches[index]);
        if (['ArrowDown', 'ArrowUp'].includes(e.key)) {
          e.preventDefault();
          setIndex((index + (e.key === 'ArrowDown' ? 1 : -1) + matches.length) % matches.length);
        }
      }} />
    <div role="listbox" id="nh-results" hidden={!q}>
      {matches.map((p, i) => <button role="option" key={p.ibge} id={'nh-' + p.ibge} aria-selected={index === i}
        onPointerDown={e => e.preventDefault()} onClick={() => choose(p)}>{p.name} · {p.uf}</button>)}
      {!matches.length && <p>Município não encontrado.</p>}
    </div>
  </div>;
}

function CityHistory({ city, data, start, end, onBack, snapshot }) {
  const { ibge, name, uf } = city;
  const correspondents = snapshot?.towns[ibge];
  const series = [data.agencies[ibge], data.posts[ibge], data.cooperatives[ibge]];
  const max = Math.max(1, ...series[0], ...series[1]);
  return <section className="nh-city" aria-label="Histórico municipal">
    <div className="nh-row"><h2>{name} · {uf}</h2>
      <button aria-label="Voltar ao resumo" onClick={onBack}><X size={21}/></button></div>
    <div className="nh-year nh-labels"><span>Posição</span><span>Agências</span><span>Postos</span><span title="Postos de cooperativas">PAC</span></div>
    {data.periods.map((period, i) => <div key={period} className={'nh-year' + (i === start || i === end ? ' nh-end' : '')}>
      <span>{dateLabel(period)}</span>
      {series.map((s, j) => <span key={j}>
        {j < 2 && <i style={{ width: (s[i] || 0) / max * 60 + '%' }} aria-hidden="true" />}
        {number(s[i])}
      </span>)}
    </div>)}
    <small>PAC · postos de cooperativas, incluídos nos postos</small>
    {(city.last || city.lastBranch) && <p>Últimos registros antes da saída no período<b><LastUnits city={city}/></b></p>}
    {correspondents && <p><b>Correspondentes em {snapshot.position}</b><br/>
      {number(correspondents.records)} {correspondents.records === 1 ? 'registro' : 'registros'} em {number(correspondents.companies)} {correspondents.companies === 1 ? 'empresa' : 'empresas'}<br/>
      {number(correspondents.both)} com movimentação de conta e pagamentos<br/>
      {Object.entries(correspondents.banks).map(unitName).join(', ')}<br/>
      {correspondents.addresses.length ? 'Endereço localizado · ' + correspondents.addresses.join(', ') : 'Endereço sem confirmação nas fontes consultadas.'}</p>}
    <button className="nh-link" onClick={onBack}>Voltar ao resumo</button>
  </section>;
}

function Summary({ rows, group, setGroup, part, setPart, counts, from, to, listed, snapshot, onChoose }) {
  const filtered = rows.filter(r => r[group]);
  const breakdown = groups[group].parts.map(key => [key, filtered.filter(r => r[group] === key)]);
  const postOnly = breakdown.find(([key]) => key === 'postOnly')?.[1] ?? [];
  const main = lastProvider(postOnly);
  const coverage = correspondentCounts(listed, snapshot);
  const pending = coverage ? listed.filter(r => !snapshot.towns[r.ibge].addresses.length) : [];
  const sameBank = coverage && main && postOnly.filter(r => r.last?.units.length === 1 &&
    r.last.units[0][0] === main.base && r.last.units[0][2] === main.kind &&
    snapshot.towns[r.ibge]?.banks[main.base]).length;
  const keptPosts = filtered.filter(r => r.after === 0 && r.pb > 0).length;
  const missing = rows.filter(r => r.after == null || (group !== 'empty' && r.before == null)).length;
  return <div className="nh-summary">
    <div className="nh-labels nh-row"><span>Escolha o recorte</span><span>Municípios</span></div>
    {Object.entries(groups).map(([id, g]) => <button key={id} className={'nh-row nh-filter' + (id === 'lastAgency' ? ' nh-subset' : '')} aria-pressed={group === id}
      onClick={() => setGroup(id)}><span>{id === 'empty' ? 'Sem agência nem posto em ' + dateLabel(to) : g.title}</span><strong>{number(counts[id])}</strong></button>)}
    <div className="nh-legend" aria-label="Filtrar o mapa e a lista">
      {breakdown.map(([key, matches]) => matches.length > 0 && <button key={key} className="nh-row"
        aria-pressed={part === key} onClick={() => setPart(part === key ? '' : key)}>
        <span>{dot(key)}{partLabel(group, key)}</span><b>{number(matches.length)}</b>
      </button>)}
      {!filtered.length && <p>Nenhum município nesse recorte.</p>}
      {!!missing && <p className="nh-missing"><i aria-hidden="true" />{amount(missing)} sem série comparável · N/D</p>}
    </div>
    <div className="nh-reading">
      {coverage && <>
        <p>Em {snapshot.position}, <b>{coverage.both === coverage.total
          ? coverage.total === 1 ? 'o município' : 'os ' + amount(coverage.total)
          : number(coverage.both) + ' de ' + amount(coverage.total)}</b> {coverage.total === 1 ? 'tinha' : 'tinham'} correspondente cadastrado para movimentação de conta e pagamentos.
          {coverage.located > 0 && <> Encontramos endereço compatível {coverage.total === 1 ? 'no município' : <>em <b>{amount(coverage.located)}</b></>}.</>}</p>
        {pending.length > 0 && <details className="nh-pending">
          <summary>Endereço sem confirmação em {amount(pending.length)}</summary>
          {pending.map(r => <button key={r.ibge} onClick={() => onChoose(r)}>{r.name} · {r.uf}</button>)}
        </details>}
      </>}
      {group === 'loss' && part !== 'branchGone' && main && main.count > postOnly.length / 2 && main.count > 1 &&
        <p>Em <b>{number(main.count)} dos {number(postOnly.length)}</b> municípios que tinham só postos, o último registro era de {main.kind === 'PAA' ? 'posto avançado' : main.kind} do {unitName([main.base, main.name])}.
          {sameBank > 0 && <> Em {snapshot.position}, o banco tinha ao menos um correspondente cadastrado em <b>{number(sameBank)}</b> deles, considerando todos os tipos de serviço.</>}</p>}
      {group === 'fewer' && keptPosts > 0 &&
        <p>Entre os que perderam a última agência, {amount(keptPosts)} ainda {keptPosts === 1 ? 'tinha' : 'tinham'} posto em {dateLabel(to)}.</p>}
      {from < firstPA && <p>A série de postos começa em dez/2016. As opções marcadas como N/D usam essa data como início da comparação.</p>}
      {group === 'empty' && from < firstPA && <p>Uma agência confirma atendimento na data inicial. Nos demais casos, a presença de postos naquela data é desconhecida.</p>}
      {group === 'empty' && from >= firstPA && <p>O total inclui os municípios que já estavam sem agência e sem posto em {dateLabel(from)}.</p>}
      {group === 'entry' && <p>Esses municípios estavam sem agência e sem posto em {dateLabel(from)}.</p>}
    </div>
  </div>;
}

function CityTable({ rows, from, to, onChoose, group, part, setPart, uf, snapshot }) {
  const [page, setPage] = useState(0);
  const size = 15, pages = Math.ceil(rows.length / size);
  function saveCsv() {
    const filename = ['Atlas-rede', uf || 'BR', from, to, group, part].filter(Boolean).join('-');
    download(new Blob([historyCsv(rows, from, to, snapshot)], { type: 'text/csv;charset=utf-8' }), filename + '.csv');
  }
  return <section className="nh-list">
    <div className="nh-row">
      <h2>{amount(rows.length)}</h2>
      <button className="nh-link" disabled={!rows.length} onClick={saveCsv}>Exportar CSV</button>
    </div>
    <p>{groups[group].title} · {dateLabel(from)} a {dateLabel(to)}{uf && ' · ' + uf}
      {part && <button className="nh-link" onClick={() => setPart('')}>{partLabel(group, part)} ×</button>}
    </p>
    <table>
      <thead><tr><th>Município</th><th>Agências</th><th>Postos</th><th>Dos quais de cooperativas</th><th>Últimos registros antes da saída</th></tr></thead>
      <tbody>{rows.slice(page * size, (page + 1) * size).map(r => <tr key={r.ibge}>
        <td><button onClick={() => onChoose(r)}>{dot(r[group])}{r.name} · {r.uf}</button></td>
        <td>{number(r.before)} → {number(r.after)}</td>
        <td>{number(r.pa)} → {number(r.pb)}</td>
        <td>{number(r.ca)} → {number(r.cb)}</td>
        <td>{r.last || r.lastBranch ? <LastUnits city={r}/> : '—'}</td>
      </tr>)}</tbody>
    </table>
    {pages > 1 && <div className="nh-pagination"><button disabled={!page} aria-label="Página anterior" onClick={() => setPage(page - 1)}><ChevronLeft size={18}/></button>
      <span>{page + 1} de {pages}</span>
      <button disabled={page >= pages - 1} aria-label="Próxima página" onClick={() => setPage(page + 1)}><ChevronRight size={18}/></button></div>}
  </section>;
}

function Notes({ snapshot }) {
  return <div className="nh-notes">
    <p><a href={source} target="_blank" rel="noreferrer">BCB · Unicad</a> · Malhas do IBGE. {snapshot ?
      <><a href={snapshot.source} target="_blank" rel="noreferrer">Correspondentes</a> · {snapshot.position}. Cadastro e endereço não garantem atendimento presencial.</> :
      <>Correspondentes, postos eletrônicos e sedes de cooperativas ficam fora da conta.{' '}
        <a href={BASE + '?view=rede&recorte=loss&de=201612&ate=202611'}>Ver correspondentes nos municípios que ficaram sem agência nem posto entre dez/2016 e nov/2026</a>.</>}</p>
    <details><summary>Critérios e fontes</summary>
      {snapshot && <>
        <p>O mapa conta agências e postos. O resumo considera os correspondentes com movimentação de conta e pagamentos (incisos II e III) no mesmo registro. A ficha municipal e o CSV mostram também o total de registros e o número de empresas por CNPJ-base. Uma empresa pode ter vários registros.</p>
        <p>Em {snapshot.checked}, cruzamos município, banco, CNPJ-base e serviço de movimentação ou pagamento com os endereços do BB e do Bradesco. Nos casos restantes com contrato da Caixa, conferimos o município e o CNPJ-base no localizador. O serviço pode variar por endereço. A consulta não informa se havia atendimento na data da saída.</p>
        <a href={BASE + 'data/territorio/correspondentes.json'} download>Correspondentes por município</a>
        {Object.entries(snapshot.locations).map(([bank, url]) => <a key={bank} href={url} target="_blank" rel="noreferrer">{bank} · endereços</a>)}
      </>}
      <p>Comparamos o número de unidades nas duas datas. A série inclui cada dezembro desde 2013 e novembro de 2026. Uma unidade pode sair e voltar entre observações. O cadastro não informa aqui a causa da mudança nem a distância até o atendimento.</p>
      <p>Agências de bancos múltiplos, comerciais e Caixa. A série de postos começa em dezembro de 2016, após a inclusão dos postos de cooperativas (PAC) e a separação dos eletrônicos em julho. Inclui postos avançados (PAA), bancários (PAB) e especializados, como os de câmbio. Alguns têm acesso restrito.</p>
      <p>Zero indica que o cadastro não registra unidade. N/D indica falta de série comparável. Boa Esperança do Norte (MT) entra em 2025. Quando a quantidade de agências ou de postos cai a zero, a lista mostra a última posição positiva de cada tipo no intervalo. O traço indica que não houve essa passagem até a data final.</p>
      <a href={BASE + 'data/territorio/ultima-agencia.json'} download>Séries e arquivos de origem</a>
      <a href={BASE + 'data/territorio/historico-unidades.json'} download>Instituições por município</a>
    </details>
  </div>;
}

function Explorer({ data }) {
  const { periods, places } = data;
  const params = new URLSearchParams(location.search);
  const initialCode = params.get('municipio');
  const initial = initialCode && places.find(p => p.ibge === initialCode);
  const [uf, setUf] = useState(data.ufs.includes(params.get('uf')) && (!initial || initial.uf === params.get('uf')) ? params.get('uf') : '');
  const [code, setCode] = useState(initial?.ibge);
  const [group, setGroup] = useState(Object.hasOwn(groups, params.get('recorte')) ? params.get('recorte') : 'loss');
  const minimum = needsPosts(group) && group !== 'empty' ? firstPA : periods[0];
  const initialFrom = periods.slice(0, -1).find(p => p === params.get('de') && p >= minimum) ?? firstPA;
  const [from, setFrom] = useState(initialFrom);
  const [to, setTo] = useState(periods.find(p => p === params.get('ate') && p > initialFrom && (group !== 'empty' || p >= firstPA)) ?? periods.at(-1));
  const start = periods.indexOf(from), end = periods.indexOf(to);
  const rows = useMemo(() => places.filter(p => !uf || p.uf === uf)
    .map(p => compareCity(p, data, start, end)), [data, places, uf, start, end]);
  const [part, setPart] = useState(() => {
    const subset = params.get('grupo');
    return groups[group].parts.includes(subset) && rows.some(r => r[group] === subset) ? subset : '';
  });
  const counts = Object.fromEntries(Object.keys(groups).map(id => [id,
    (id === 'empty' ? to < firstPA : from < firstPA && needsPosts(id)) ? null : rows.filter(r => r[id]).length]));
  const city = rows.find(r => r.ibge === code);
  const mapRows = useMemo(() => city && !uf ? rows.filter(r => r.uf === city.uf) : rows, [rows, uf, city]);
  const listed = rows.filter(r => r[group] && (!part || r[group] === part));
  const snapshot = correspondentSnapshot(data, from, to, group);
  useEffect(() => {
    const url = new URL(location.href);
    for (const [key, value] of Object.entries({ municipio: code, uf, de: from, ate: to, recorte: group, grupo: part })) {
      if (value) url.searchParams.set(key, value);
      else url.searchParams.delete(key);
    }
    history.replaceState(history.state, '', url);
  }, [code, uf, from, to, group, part]);

  const previousScroll = useRef(0);
  function choose(r) {
    if (!city) previousScroll.current = window.scrollY;
    setCode(r.ibge);
    if (uf && uf !== r.uf) { setUf(r.uf); setPart(''); }
    window.scrollTo({ top: 0 });
  }
  function closeCity() {
    setCode(null);
    requestAnimationFrame(() => window.scrollTo({ top: previousScroll.current }));
  }
  function changeGroup(id) {
    if (counts[id] == null) {
      setFrom(firstPA);
      if (to <= firstPA) setTo(periods.at(-1));
    }
    setGroup(id); setPart('');
  }
  return <article className="nh tc-page-content">
    <header className="nh-row nh-heading">
      <h1>Agências e postos nos municípios</h1>
      <CitySearch places={places} onChoose={choose}/>
    </header>
    <div className="nh-spread">
      <div className="nh-panel">
        <div className="nh-controls">
          <label>De<select value={from} onChange={e => { setFrom(e.target.value); setPart(''); }}>
            {options(periods.filter(p => p >= minimum && p < to))}
          </select></label>
          <label>Até<select value={to} onChange={e => { setTo(e.target.value); setPart(''); }}>
            {options(periods.slice(start + 1).filter(p => group !== 'empty' || p >= firstPA))}
          </select></label>
          <label>UF<select value={uf} onChange={e => { setUf(e.target.value); setCode(null); setPart(''); }}>
            <option value="">Brasil</option>{data.ufs.map(u => <option key={u}>{u}</option>)}
          </select></label>
        </div>
        {city ? <CityHistory {...{ city, data, start, end, snapshot }} onBack={closeCity}/> :
          <Summary {...{ rows, group, part, setPart, counts, from, to, listed, snapshot }} onChoose={choose} setGroup={changeGroup}/>}
      </div>
      <div>
        <HistoryMap {...{ data, group, part, city }} rows={mapRows} uf={city?.uf || uf} onChoose={choose}/>
        {city && <p className="nh-context">{city.name} · {city.uf} · IBGE {city.ibge}</p>}
      </div>
    </div>
    {group === 'loss' && from === firstPA && to === '202611' && !snapshot &&
      <p role="status">Dados de correspondentes indisponíveis. O CSV inclui apenas agências e postos.</p>}
    <Notes snapshot={city && !snapshot?.towns[city.ibge] ? null : snapshot}/>
    <div hidden={!!city}>
      <CityTable key={[from, to, group, uf, part].join()} rows={listed} {...{ from, to, group, uf, part, setPart, snapshot }} onChoose={choose}/>
    </div>
  </article>;
}

export default function NetworkHistory() {
  const [data, setData] = useState(null), [error, setError] = useState('');
  useEffect(() => {
    const controller = new AbortController();
    const correspondents = fetch(BASE + 'data/territorio/correspondentes.json', { signal: controller.signal })
      .then(res => res.ok ? res.json() : null).catch(() => null);
    Promise.all([...paths.map(async path => {
      const response = await fetch(BASE + 'data/' + path, { signal: controller.signal });
      if (!response.ok) throw Error('O histórico municipal está indisponível.');
      return response.json();
    }), correspondents]).then(([series, units, places, municipalities, states, correspondents]) => {
      const cities = places.map(p => ({ ...p, search: normalize(p.name + ' ' + p.uf + ' ' + p.ibge) }))
        .sort((a, b) => rank.compare(a.name, b.name) || a.uf.localeCompare(b.uf));
      setData({ ...series, places: cities, units, municipalities, states, correspondents, ufs: [...new Set(places.map(p => p.uf))].sort() });
    }).catch(e => { if (e.name !== 'AbortError') setError('O histórico municipal está indisponível.'); });
    return () => controller.abort();
  }, []);
  if (error) return <div className="tc-boot" role="alert">{error}<button onClick={() => location.reload()}>Recarregar</button></div>;
  if (!data) return <div className="tc-boot" role="status">Carregando o histórico dos municípios…</div>;
  return <Explorer data={data}/>;
}
