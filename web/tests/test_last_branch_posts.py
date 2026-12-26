"""Municipal PA and PAC histories, with the two Unicad layouts."""
from pathlib import Path
import sys
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "tools"))
from export_last_branch import MunicipalityIndex
from last_branch_posts import count_posts


def table(period, *records):
    columns = ["CNPJ", "", "SEGMENTO", "", "", "", "", "", "CEP", "MUNICÍPIO", "UF"]
    if period >= "202412":
        columns.append("DATA INICIO")
    columns.extend(["DDD", "FONE", "Antigo TIPO DE DEPENDÊNCIA*", "", ""])
    if period >= "202012":
        columns.append("ID INSTALAÇÃO")
    if period >= "202112":
        columns.append("MUNICIPIO IBGE")
    return [[] for _ in range(9)] + [columns, *records, [""], ["FONTE: UNICAD"]]


def record(kind="PAC", *, segment="Cooperativa de Crédito", city="GUARAMIRIM",
           uf="SC", cep="89270-000", extra=0, modern=True):
    data = ["00.000.000", "", segment] + [""] * (5 + extra) + [cep, city, uf]
    if modern:
        data.append("2020-01-01")
    data.extend(["", "", f"Posto - {kind}", "", ""])
    return data


class MunicipalPosts(unittest.TestCase):
    def setUp(self):
        self.index = MunicipalityIndex({
            "4206504": {"name": "Guaramirim", "uf": "SC"},
            "5208707": {"name": "Goiânia", "uf": "GO"},
            "3549805": {"name": "São José do Rio Preto", "uf": "SP"},
        })

    def test_pacs_are_a_subset_of_all_posts(self):
        coop = record() + [555.0, 4206504.0]
        bank = record("PAB", segment="Banco Múltiplo") + [556.0, "4206504"]
        self.assertEqual(count_posts("202611", table("202611", coop, bank), self.index),
                         ({"4206504": 2}, {"4206504": 1}))

    def test_known_extra_address_columns_preserve_historical_pac(self):
        row = record(extra=2, modern=False) + [9999201385.0]
        self.assertEqual(count_posts("202012", table("202012", row), self.index),
                         ({"4206504": 1}, {"4206504": 1}))
        with self.assertRaisesRegex(ValueError, "desalinhadas"):
            count_posts("201712", table("201712", row), self.index)

    def test_coded_year_teaches_an_earlier_spelling_without_an_ibge_column(self):
        row = record(city="GRAFIA ANTIGA")
        count_posts("202611", table("202611", row + [555.0, "4206504"]), self.index)
        historic = table("201612", record(city="GRAFIA ANTIGA", modern=False))
        self.assertEqual(count_posts("201612", historic, self.index),
                         ({"4206504": 1}, {"4206504": 1}))

    def test_missing_codes_require_documented_exceptions(self):
        go = record("PAB", segment="Banco Múltiplo", uf="GO", city="GOIANA",
                    cep="74115-100") + [9998901824.0, ""]
        sp = record("PAA", segment="Financeira", uf="SP", city="SAO JOSE DO RIO PRETO",
                    cep="15090-045", extra=1) + [""]
        sp[0] = "48.703.388"
        self.assertEqual(count_posts("202611", table("202611", go, sp), self.index),
                         ({"5208707": 1, "3549805": 1}, {}))
        go[-2] = 444.0
        with self.assertRaisesRegex(ValueError, "IBGE"):
            count_posts("202611", table("202611", go), self.index)

    def test_reject_unknown_or_inconsistent_post_records(self):
        period = "202611"
        row = record() + [123.0, "4206504"]
        for records in (
            [row, row],
            [record("PAE") + row[-2:]],
            [record("PAA") + row[-2:]],
            [record(segment="Banco Múltiplo") + row[-2:]],
            [record(uf="SP") + row[-2:]],
            [record() + [123.0, ""]],
        ):
            with self.subTest(records=records), self.assertRaises(ValueError):
                count_posts(period, table(period, *records), self.index)

    def test_do_not_assign_zeros_before_comparable_coverage(self):
        with self.assertRaisesRegex(ValueError, "Layout"):
            count_posts("201512", table("201512", record(modern=False)), self.index)
        with self.assertRaisesRegex(ValueError, "sem município"):
            count_posts("201612", table("201612", record(city="DESCONHECIDO", modern=False)), self.index)
