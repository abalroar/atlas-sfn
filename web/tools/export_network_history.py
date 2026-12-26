#!/usr/bin/env python3
"""Recover agencies and PA groups in the positive snapshot before each observed zero.

Run after export_last_branch.py with the same --cache. The output is indexed
by the positive period, then IBGE code. Groups are [CNPJ base, name, type, count].
"""
from __future__ import annotations

import argparse
from collections import Counter
import json
from pathlib import Path
import re

if __package__:
    from . import export_last_branch as history
    from .last_branch_posts import _offset, count_posts
else:
    import export_last_branch as history
    from last_branch_posts import _offset, count_posts


OUTPUT = history.TERRITORY / "historico-unidades.json"


def groups_before_zero(period, table, index, expected, kind):
    """Read groups after count_posts or count_agencies has validated this table."""
    groups = {code: Counter() for code in expected}
    for row in table[10:]:
        if not any(row) or history.text(row[0]).startswith("FONTE:"):
            continue
        if kind == "agencies":
            if history.text(row[4]) not in history.SEGMENTS:
                continue
            name, uf = map(history.text, row[12:14])
            # count_agencies validated the single misaligned Caixa record.
            if period == "201912" and uf == "79117-010":
                name, uf = map(history.text, row[14:16])
            subtype, institution = "Agência", history.text(row[3])
        else:
            shift = _offset(period, row)
            name, uf = map(history.text, row[9 + shift:11 + shift])
            # count_posts validates the specific Unicad spelling exception.
            if uf == "GO" and name == "GOIANA" and period in {"202512", "202611"}:
                name = "GOIANIA"
            column = 14 if period >= "202412" else 13
            subtype = history.text(row[column + shift]).rpartition(" - ")[2]
            institution = history.text(row[1])
        code = index.lookup(uf, name)
        if code not in groups:
            continue
        base = history.text(row[0]).replace(".", "")
        if not re.fullmatch(r"[0-9]{1,8}", base) or not institution:
            raise ValueError(f"Instituição inválida em {period}, município {code}")
        groups[code][base.zfill(8), institution, subtype] += 1

    result = {}
    for code, counts in sorted(groups.items()):
        if counts.total() != expected[code]:
            raise ValueError(f"Grupos de unidades divergentes em {period}, município {code}")
        result[code] = [[*key, count] for key, count in sorted(counts.items())]
    return result


def build(cache, download=False):
    source = json.loads(history.OUTPUT.read_bytes())
    places_raw = (history.TERRITORY / "places.json").read_bytes()
    if (source["periods"] != history.PERIODS
            or source["sources"]["placesSha256"] != history.sha(places_raw)):
        raise ValueError("Cadastro ou períodos divergentes de ultima-agencia.json")
    places = {item["ibge"]: item for item in json.loads(places_raw)}
    index = history.MunicipalityIndex(places)
    output, cooperatives = {}, {}
    for kind, archive in (("agencies", "agencias"), ("posts", "postos")):
        counts, groups = {}, {}
        for i in reversed(range(len(history.PERIODS))):
            period = history.PERIODS[i]
            if kind == "posts" and period < history.POSTS_FROM:
                break
            receipt = source["sources"][archive][period]
            table, _ = history.load_source(cache, period, archive, download, receipt)
            if kind == "agencies":
                counts[period] = history.count_agencies(period, table, index)
            else:
                counts[period], cooperatives[period] = count_posts(period, table, index)
            if i + 1 == len(history.PERIODS):
                continue
            expected = {code: values[i] for code, values in source[kind].items()
                        if values[i] is not None and values[i] > 0 and values[i + 1] == 0}
            if expected:
                groups[period] = groups_before_zero(period, table, index, expected, kind)
        if history.series(places, counts) != source[kind]:
            raise ValueError(f"Série {kind} divergente de ultima-agencia.json")
        output[kind] = dict(sorted(groups.items()))
    if history.series(places, cooperatives) != source["cooperatives"]:
        raise ValueError("Série de PAC divergente de ultima-agencia.json")
    return output


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--cache", type=Path, default=history.ROOT / "data/cache/ultima-agencia")
    parser.add_argument("--download", action="store_true", help="Baixar os ZIPs ausentes do BCB.")
    parser.add_argument("--output", type=Path, default=OUTPUT)
    args = parser.parse_args()
    data = build(args.cache, args.download)
    history.write(args.output, history.encode(data))
    print(args.output, {kind: sum(map(len, groups.values())) for kind, groups in data.items()})
