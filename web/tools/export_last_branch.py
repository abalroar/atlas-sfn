#!/usr/bin/env python3
"""Build the annual Unicad municipal series for A última agência (see LAST_BRANCH.md)."""
from __future__ import annotations

import argparse
from collections import Counter
from datetime import datetime
from functools import lru_cache
from io import BytesIO
import json
from pathlib import Path
import re
import unicodedata
from zipfile import ZipFile

import requests

if __package__:
    from .export_network import RETAIL_SEGMENTS, ROOT, encode, sha, write
    from .last_branch_posts import count_posts
else:
    from export_network import RETAIL_SEGMENTS, ROOT, encode, sha, write
    from last_branch_posts import count_posts


TERRITORY = ROOT / "web/public/data/territorio"
OUTPUT = TERRITORY / "ultima-agencia.json"
BCB = "https://www.bcb.gov.br/content/estabilidadefinanceira/agenciasconsorcio"
PERIODS = [f"{year}12" for year in range(2013, 2026)] + ["202611"]
POSTS_FROM = "201612"
BOA_ESPERANCA = "5101837"
SEGMENTS = RETAIL_SEGMENTS | {"Banco do Brasil - Banco Múltiplo"}
# Spellings in registers without IBGE identifiers and absent from later coded records.
ALIASES = {
    ("MT", "POXOREO"): "5107008",
    ("PB", "CAMPO DE SANTANA"): "2516409",
    ("PE", "IGUARACI"): "2606903",
    ("RJ", "PARATI"): "3303807",
    ("RN", "AUGUSTO SEVERO"): "2401305",
    ("SC", "PRESIDENTE CASTELO BRANCO"): "4213906",
}


@lru_cache(maxsize=30000)
def normalized(name):
    return re.sub("[^A-Z0-9]", "", unicodedata.normalize("NFKD", name.upper()))


class MunicipalityIndex:
    """Learn Unicad spellings from coded years before reading earlier workbooks."""

    def __init__(self, places):
        self.places = places
        self.names = {}
        for code, place in places.items():
            self.register(place["uf"], place["name"], code)
        for (uf, name), code in ALIASES.items():
            if code in places:
                self.register(uf, name, code)

    def register(self, uf, name, code):
        key = uf, normalized(name)
        if code not in self.places or self.places[code]["uf"] != uf:
            raise ValueError(f"Código IBGE ou UF divergente: {code} ({uf})")
        if not key[1] or self.names.setdefault(key, code) != code:
            raise ValueError(f"Nome municipal vazio ou ambíguo: {name} ({uf})")

    def lookup(self, uf, name):
        if uf == "DF" and name.strip():
            return "5300108"  # All administrative regions belong to Brasília in IBGE.
        return self.names.get((uf, normalized(name)))


def text(value):
    return str(int(value)) if isinstance(value, float) and value.is_integer() else str(value).strip()


def count_agencies(period, table, index):
    header = [normalized(text(x)) for x in table[9]]
    if (len(header) < 14 or header[:3] != ["CNPJ", "SEQUENCIALDOCNPJ", "DVDOCNPJ"] or header[4] != "SEGMENTO"
            or header[12] != "MUNICIPIO" or header[13] not in {"UF", "ESTADO"}):
        raise ValueError(f"Layout de agências desconhecido em {period}")
    ibge = header.index("MUNICIPIOIBGE") if "MUNICIPIOIBGE" in header else None
    if (ibge is not None) != (period >= "202112"):
        raise ValueError(f"Coluna IBGE inesperada ou ausente em {period}")
    counts, seen = Counter(), set()
    for row in table[10:]:
        if not any(row) or text(row[0]).startswith("FONTE:"):
            continue
        base = text(row[0])
        cnpj = base.replace(".", "").zfill(8) + text(row[1]).zfill(4) + text(row[2]).zfill(2)
        if not all(text(x) for x in row[:3]) or not re.fullmatch(r"\d{14}", cnpj) or cnpj in seen:
            raise ValueError(f"CNPJ inválido ou repetido em {period}")
        seen.add(cnpj)
        if text(row[4]) not in SEGMENTS:
            continue
        name, uf = text(row[12]), text(row[13])
        # Two extra address columns in this row shift município and UF right.
        if (period, cnpj, uf) == ("201912", "00360305474165", "79117-010"):
            name, uf = text(row[14]), text(row[15])
        if ibge is not None:
            code = text(row[ibge])
            index.register(uf, name, code)
        else:
            code = index.lookup(uf, name)
            if not code:
                raise ValueError(f"Agência sem município em {period}: {name} ({uf})")
        counts[code] += 1
    if not counts or len(seen) != len(table) - 12:
        raise ValueError(f"Quantidade de registros de agências inconsistente em {period}")
    return counts


def read_table(data, period, kind):
    from python_calamine import CalamineWorkbook

    with ZipFile(BytesIO(data)) as archive:
        member, = archive.namelist()
        if member not in {f"{period}{kind.upper()}.xls", f"{period}{kind.upper()}.xlsx"}:
            raise ValueError(f"Planilha inesperada em {kind}/{period}")
        workbook = CalamineWorkbook.from_filelike(BytesIO(archive.read(member)))
        table = workbook.get_sheet_by_index(0).to_python()
    if len(table) < 13 or not table[6] or not table[-1] or not text(table[-1][0]).startswith("FONTE:"):
        raise ValueError(f"Posição ou rodapé inválido em {kind}/{period}")
    position = datetime.strptime(text(table[6][0]), "Posição: %d.%m.%Y")
    if position.strftime("%Y%m") != period:
        raise ValueError(f"Posição divergente em {kind}/{period}")
    return table, position.date().isoformat()


def load_source(cache, period, kind, download, expected):
    filename = f"{period}{kind.upper()}.zip"
    url = f"{BCB}/{kind}/{filename}"
    path = cache / filename
    if not path.exists() and download:
        response = requests.get(url, timeout=(15, 90))
        response.raise_for_status()
        data = response.content
    else:
        data = path.read_bytes()
    digest = sha(data)
    if expected and digest != expected["sha256"]:
        raise ValueError(f"SHA-256 divergente em {filename}")
    table, date = read_table(data, period, kind)
    if not path.exists():
        write(path, data)
    return table, {"url": url, "sha256": digest, "bytes": len(data), "position": date}


def series(places, counts):
    result = {code: [] for code in sorted(places)}
    for period in PERIODS:
        data = counts.get(period)
        if data is not None:
            if not data or data.keys() - places.keys() or any(type(n) is not int or n < 0 for n in data.values()):
                raise ValueError(f"Contagem municipal inconsistente em {period}")
            if period < "202501" and BOA_ESPERANCA in data:
                raise ValueError(f"Boa Esperança do Norte inexistente em {period}")
        for code, values in result.items():
            missing = data is None or (code == BOA_ESPERANCA and period < "202501")
            values.append(None if missing else data.get(code, 0))
    return result


def build(cache, download=False):
    places_raw = (TERRITORY / "places.json").read_bytes()
    records = json.loads(places_raw)
    places = {place["ibge"]: place for place in records}
    if len(places) != len(records) or len(places) != 5571 or BOA_ESPERANCA not in places:
        raise ValueError("Cadastro de municípios duplicado ou incompleto")
    index = MunicipalityIndex(places)
    # The checked-in output pins the bytes of each official archive for reproduction.
    pinned = json.loads(OUTPUT.read_bytes())["sources"] if OUTPUT.exists() else {}
    sources = {"placesSha256": sha(places_raw), "agencias": {}, "postos": {}}
    agencies, posts, cooperatives = {}, {}, {}
    for period in reversed(PERIODS):
        table, receipt = load_source(cache, period, "agencias", download, pinned.get("agencias", {}).get(period))
        agencies[period] = count_agencies(period, table, index)
        receipt["selected"] = agencies[period].total()
        sources["agencias"][period] = receipt

    for period in reversed(PERIODS):
        if period < POSTS_FROM:
            continue
        table, receipt = load_source(cache, period, "postos", download, pinned.get("postos", {}).get(period))
        posts[period], cooperatives[period] = count_posts(period, table, index)
        if any(n > posts[period].get(code, 0) for code, n in cooperatives[period].items()):
            raise ValueError(f"Há mais PACs do que postos em {period}")
        receipt.update(selected=posts[period].total(), cooperative=cooperatives[period].total())
        sources["postos"][period] = receipt
    return {"periods": PERIODS, "agencies": series(places, agencies),
            "posts": series(places, posts), "cooperatives": series(places, cooperatives), "sources": sources}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--cache", type=Path, default=ROOT / "data/cache/ultima-agencia")
    parser.add_argument("--download", action="store_true", help="Baixar do BC os ZIPs ausentes.")
    parser.add_argument("--output", type=Path, default=OUTPUT)
    args = parser.parse_args()
    data = build(args.cache, args.download)
    write(args.output, encode(data))
    print(f"{args.output}: {len(data['agencies'])} municípios, {len(PERIODS)} posições")


if __name__ == "__main__":
    main()
