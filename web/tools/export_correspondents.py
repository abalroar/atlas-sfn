"""Snapshot of BCB correspondents for towns that lost their last branch or PA.

Only municipal totals and the identity of contracting banks leave the build.
The Olinda endpoint rolls forward. Keep raw snapshots outside the repository.
"""
from __future__ import annotations

import argparse
from collections import defaultdict
import csv
import hashlib
import json
from pathlib import Path
import re
import unicodedata

DATA = Path(__file__).resolve().parents[1] / "public/data/territorio"
BCB = "https://dadosabertos.bcb.gov.br/dataset/correspondentes"
SOURCES = {
    "BB": "https://opendata.api.bb.com.br/open-banking/channels/v2/banking-agents",
    "Bradesco": "https://api.bradesco.com/bradesco/open-banking/channels/v2/banking-agents",
    "Caixa": "https://www.caixa.gov.br/atendimento/Paginas/encontre-a-caixa.aspx",
}
BANKS = {"BB": "00000000", "Bradesco": "60746948", "Caixa": "00360305"}
# Historical names and spelling variants, checked against IBGE code and UF.
ALIASES = {
    "1706001": {"COUTODEMAGALHAES"}, "1708254": {"FORTALEZADOTABOCAO"},
    "2209658": {"SAOFRANCISCODEASSISPIAUI"}, "2401206": {"ARES"},
    "2405306": {"BOASAUDE", "BOASAUDEJANUARIOCICCO"}, "2410306": {"SERRACAIADAPRESJUSCELINO"},
    "2606903": {"IGUARACI"}, "2928505": {"SANTATERESINHA"},
}
SERVICES = {
    "REALIZA_RECEBIMENTOS_PAGAMENTOS_TRANSFERENCIAS_ELETRONICAS": "II",
    "RECEBIMENTOS_PAGAMENTOS_QUALQUER_NATUREZA_EXECUCAO_CONTRATOS_CONVENIO": "III",
}
# Dated checks at Encontre a Caixa, only for the 16 remaining towns with
# a Caixa contract. One matching CNPJ base, street, CEP and town per result.
CAIXA = {
    "Lotérica": "2511707 1600238 1720853 2604403 2615508 3156205 3500204 3510153 3510906 3517208 3544707 3551207 4120408 5216908".split(),
    "Caixa Aqui": ["1600055"],
}
SHA = "5f5ed53e44ab46324f36a45b4b200c5abcd51c343b5f2b5eb14da18b4f761649"


def selection(series):
    first, last = (series["periods"].index(p) for p in ("201612", "202611"))
    codes = set()
    for code, a in series["agencies"].items():
        p = series["posts"][code]
        if a[first] is not None and p[first] is not None and a[first] + p[first] > 0 and a[last] == p[last] == 0:
            codes.add(code)
    return codes


def register(records, towns):
    seen, eligible = set(), defaultdict(set)
    companies = defaultdict(set)
    totals = {code: {"records": 0, "both": 0, "banks": {}, "addresses": []} for code in towns}
    for row in records:
        if row["Posicao"] != "24/12/2026":
            raise ValueError("Outra data exige nova conferência dos endereços.")
        code = row["MunicipioIBGE"]
        if code not in towns:
            continue
        bank, root = row["CnpjContratante"], row["CnpjCorrespondente"]
        key = (code, root, row["Ordem"])
        if towns[code]["uf"] != row["UF"] or key in seen or not re.fullmatch(r"\d{8}", root):
            raise ValueError(f"Município, instalação ou CNPJ divergente em {code}.")
        seen.add(key)
        companies[code].add(root)
        service = set(re.findall(r"Inc\. ([IVX]+)", row["ServicosCorrespondentes"])) & {"II", "III"}
        eligible[code, bank, root].update(service)
        item = totals[code]
        item["records"] += 1
        item["both"] += len(service) == 2
        item["banks"][bank] = row["NomeContratante"]
    for code, item in totals.items():
        if not item["records"]:
            raise ValueError(f"Município sem observação em {code}.")
        item["companies"] = len(companies[code])
    return totals, eligible


def norm(name):
    return re.sub("[^A-Z]", "", unicodedata.normalize("NFKD", name.upper()))


def addresses(directory, label, towns, eligible):
    """BB supplies 0 + six digits without the check digit. Bradesco supplies seven."""
    short = {"0" + code[:6]: code for code in towns}
    bank = BANKS[label]
    found, count, digest = set(), 0, hashlib.sha256()
    page = 1
    while True:
        raw = (directory / (f"bb{page}k.json" if label == "BB" else f"brad{page}.json")).read_bytes()
        digest.update(raw)
        result = json.loads(raw)
        if result["links"]["self"] != f"{SOURCES[label]}?page={page}&page-size=1000":
            raise ValueError(f"Página inesperada de {label}.")
        for group in result["data"]:
            if group["participant"]["cnpjNumber"][:8] != bank:
                raise ValueError(f"Participante divergente em {label}.")
            for agent in group["bankingAgents"]:
                count += 1
                root = agent["identification"]["cnpjNumber"][:8]
                services = {SERVICES.get(s["code"]) for s in agent["services"]}
                for location in agent["locations"]:
                    addr = location.get("postalAddress", {})
                    code = str(addr.get("ibgeCode"))
                    if label == "BB":
                        code = short.get(code)
                    if code not in towns or not services.intersection(eligible.get((code, bank, root), ())):
                        continue
                    if addr.get("countrySubDivision") != towns[code]["uf"]:
                        continue
                    street = (addr.get("address") or "").strip().upper()
                    if street in ("", "NA", "N/A", "-", "NULL") or not str(addr.get("postCode") or "").rstrip("0"):
                        continue
                    name = norm(addr.get("townName", ""))
                    if name != norm(towns[code]["name"]) and name not in ALIASES.get(code, ()):
                        continue
                    found.add(code)
        if page == result["meta"]["totalPages"]:
            break
        page += 1
    if count != result["meta"]["totalRecords"]:
        raise ValueError(f"Arquivo incompleto de {label}.")
    return found, digest.hexdigest()


def build(csv_file, bb, bradesco):
    codes = selection(json.loads((DATA / "ultima-agencia.json").read_bytes()))
    towns = {p["ibge"]: p for p in json.loads((DATA / "places.json").read_bytes()) if p["ibge"] in codes}
    if len(towns) != 743 or hashlib.sha256(csv_file.read_bytes()).hexdigest() != SHA:
        raise ValueError("O arquivo ou o recorte mudou. Confira a data, a cobertura e os endereços.")
    with csv_file.open(encoding="utf-8-sig", newline="") as stream:
        totals, eligible = register(csv.DictReader(stream), towns)
    hashes = {"BCB": SHA}
    for bank, directory in (("BB", bb), ("Bradesco", bradesco)):
        found, hashes[bank] = addresses(directory, bank, towns, eligible)
        for code in found:
            totals[code]["addresses"].append(bank)
    pending = {k for k, item in totals.items() if not item["addresses"] and BANKS["Caixa"] in item["banks"]}
    if pending != set(CAIXA["Lotérica"] + CAIXA["Caixa Aqui"] + ["2300150"]):
        raise ValueError("Verificar novamente os casos da Caixa.")
    for label, checked in CAIXA.items():
        for code in checked:
            totals[code]["addresses"].append(label)
    return {"from": "201612", "to": "202611", "position": "24/12/2026", "checked": "25/12/2026",
            "source": BCB, "locations": SOURCES, "sha256": hashes, "towns": totals}


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    for param in ("csv", "bb", "bradesco"):
        parser.add_argument(param, type=Path)
    args = parser.parse_args()
    result = build(args.csv, args.bb, args.bradesco)
    (DATA / "correspondentes.json").write_text(json.dumps(
        result, sort_keys=True, ensure_ascii=False, separators=(",", ":")) + "\n", encoding="utf-8")
