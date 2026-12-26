"""Unicad POSTOS, including PACs, from the new July 2016 perimeter onward."""
from collections import Counter


# A few address fields contain extra separators. The CEP, municipality, UF and
# all subsequent columns on these rows move together by one or two positions.
_SHIFTED = {
    ("201812", "89270-000", "GUARAMIRIM", "SC"): 2,
    ("201912", "89270-000", "GUARAMIRIM", "SC"): 2,
    ("202012", "89270-000", "GUARAMIRIM", "SC"): 2,
    ("201912", "13080-650", "CAMPINAS", "SP"): 1,
    ("202012", "76450-000", "MINACU", "GO"): 1,
    ("202012", "59178-000", "TIBAU DO SUL", "RN"): 2,
    ("202611", "15090-045", "SAO JOSE DO RIO PRETO", "SP"): 1,
}
_POST_TYPES = {"PAB", "PAC", "PAA", "PCP", "PCO", "PAM", "PAP", "PAT", "PCT"}


def _offset(period, row):
    if len(str(row[10]).strip()) == 2:
        return 0
    for shift in (1, 2):
        key = (period, *(str(x).strip() for x in row[8 + shift:11 + shift]))
        if _SHIFTED.get(key) == shift:
            return shift
    raise ValueError(f"Colunas de posto desalinhadas em {period}")


def _identifier(cell):
    return str(cell).strip().removesuffix(".0")


def count_posts(period, table, index):
    """Count all PA registrations and their PAC subset. Read coded years first.

    The separate PAE register and cooperative headquarters are outside POSTOS.
    The caller handles missing years and municipalities not yet established.
    """
    header = [str(value).strip().upper() for value in table[9]]
    kind = 14 if period >= "202412" else 13
    if (period < "201612" or len(header) <= kind or header[0] != "CNPJ"
            or header[2] != "SEGMENTO" or header[8] != "CEP" or header[10] != "UF"
            or header[9] not in {"MUNICIPIO", "MUNICÍPIO"}
            or "TIPO DE DEPENDÊNCIA" not in header[kind]):
        raise ValueError(f"Layout de postos desconhecido em {period}")
    installation = header.index("ID INSTALAÇÃO") if "ID INSTALAÇÃO" in header else None
    ibge = header.index("MUNICIPIO IBGE") if "MUNICIPIO IBGE" in header else None
    if (installation is not None) != (period >= "202012") or (ibge is not None) != (period >= "202112"):
        raise ValueError(f"Coluna de identificação de postos inconsistente em {period}")

    posts, cooperatives, seen = Counter(), Counter(), set()
    for row in table[10:]:
        if not any(row) or str(row[0]).strip().startswith("FONTE:"):
            continue
        shift = _offset(period, row)
        cep, name, uf = (str(value).strip() for value in row[8 + shift:11 + shift])
        segment = str(row[2]).strip()
        subtype = str(row[kind + shift]).strip().rpartition(" - ")[2]
        if (not segment or subtype not in _POST_TYPES
                or (subtype == "PAC") != (segment == "Cooperativa de Crédito")):
            raise ValueError(f"Tipo ou segmento de posto inconsistente em {period}")

        # The shifted São José row ends before the ID and IBGE columns.
        truncated = period == "202611" and shift == 1
        identifier = None
        if installation is not None and not truncated:
            identifier = _identifier(row[installation + shift])
            if not identifier.isdigit() or identifier in seen:
                raise ValueError(f"ID de instalação inválido ou repetido em {period}")
            seen.add(identifier)

        if truncated and (subtype != "PAA" or str(row[0]).strip() != "48.703.388"):
            raise ValueError(f"Posto truncado desconhecido em {period}")
        if ibge is not None and not truncated:
            code = _identifier(row[ibge])
            # Both editions spell Goiânia as GOIANA with no IBGE code for
            # this particular installation. Goiana in Pernambuco is unrelated.
            if (period in {"202512", "202611"} and not code
                    and (identifier, cep, uf, name) == ("9998901824", "74115-100", "GO", "GOIANA")):
                code = index.lookup("GO", "GOIANIA")
            else:
                index.register(uf, name, code)
        else:
            code = index.lookup(uf, name)
        if not code or code not in index.places or index.places[code]["uf"] != uf:
            raise ValueError(f"Posto sem município válido em {period}: {name} ({uf})")
        posts[code] += 1
        if subtype == "PAC":
            cooperatives[code] += 1

    if not posts or posts.total() != len(table) - 12:
        raise ValueError(f"Quantidade de postos inconsistente em {period}")
    return posts, cooperatives
