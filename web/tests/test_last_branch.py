"""Regression tests for Unicad history. No raw archives, network or Calamine needed."""
from collections import Counter
from io import BytesIO
from pathlib import Path
import sys
import tempfile
import unittest
from unittest.mock import MagicMock, patch
from zipfile import ZipFile

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "tools"))
import export_last_branch as history


def agency(seq, name="Tacima", uf="PB", segment="Banco Comercial", code=None):
    row = ["00.000.000", seq, 1.0, "Instituição", segment] + [""] * 7 + [name, uf]
    if code is not None:
        row.append(code)
    return row


def workbook(*rows, coded=False):
    header = ["CNPJ", "SEQUENCIAL DO CNPJ", "DV DO CNPJ", "", "SEGMENTO"] + [""] * 7 + ["MUNICÍPIO", "UF"]
    if coded:
        header.append("MUNICIPIO IBGE")
    return [[] for _ in range(9)] + [header, *rows, [], ["FONTE: IF"]]


class LastBranch(unittest.TestCase):
    def setUp(self):
        self.index = history.MunicipalityIndex({
            "2516409": {"name": "Tacima", "uf": "PB"},
            "2507507": {"name": "João Pessoa", "uf": "PB"},
            "5300108": {"name": "Brasília", "uf": "DF"},
            "5002704": {"name": "Campo Grande", "uf": "MS"},
        })

    def test_retail_scope_includes_historical_bb_and_df_is_one_municipality(self):
        data = workbook(
            agency(1.0, "CAMPO DE SANTANA", segment="Banco do Brasil - Banco Múltiplo"),
            agency(2, "BRASILIA (GAMA)", "DF"),
            agency(3, "Brasília", "DF", "Caixa Econômica Federal"),
            agency(4, "JOAO PESSOA ", segment="Banco Múltiplo"),
            agency(5, segment="Banco de Câmbio"),
            agency(6, segment="Banco Comercial Estrangeiro - Filial no país"),
        )
        self.assertEqual(history.count_agencies("201312", data, self.index),
                         {"2516409": 1, "2507507": 1, "5300108": 2})

    def test_2019_shifted_row_is_specific_to_one_cnpj_and_edition(self):
        row = agency(4741, "VILA NASSER", "79117-010", "Caixa Econômica Federal") + ["CAMPO GRANDE", "MS"]
        row[0], row[2] = "00.360.305", 65
        self.assertEqual(history.count_agencies("201912", workbook(row), self.index), {"5002704": 1})
        with self.assertRaisesRegex(ValueError, "sem município"):
            history.count_agencies("201812", workbook(row), self.index)
        row[1] = 4742
        with self.assertRaisesRegex(ValueError, "sem município"):
            history.count_agencies("201912", workbook(row), self.index)

    def test_duplicate_cnpj_and_inconsistent_ibge_fail_closed(self):
        with self.assertRaisesRegex(ValueError, "CNPJ"):
            history.count_agencies("202012", workbook(agency(1), agency("0001")), self.index)
        with self.assertRaisesRegex(ValueError, "Coluna IBGE"):
            history.count_agencies("202112", workbook(agency(1)), self.index)
        for code in ("", "9999999", "5002704", "2507507"):
            with self.subTest(code=code), self.assertRaisesRegex(ValueError, "divergente|ambíguo"):
                history.count_agencies("202112", workbook(agency(1, code=code), coded=True), self.index)

    def test_later_source_spelling_resolves_earlier_rows_only_with_same_uf(self):
        row = agency(1, "NOME ANTIGO", code=2516409.0)
        history.count_agencies("202112", workbook(row, coded=True), self.index)
        self.assertEqual(self.index.lookup("PB", "Nome antigo"), "2516409")
        self.assertIsNone(self.index.lookup("PA", "Nome antigo"))

    def test_missing_coverage_and_new_municipality_stay_distinct_from_zero(self):
        places = {**self.index.places, history.BOA_ESPERANCA: {"name": "Boa Esperança do Norte", "uf": "MT"}}
        series = history.series(places, {"201612": Counter({"2516409": 1}), "202512": Counter({"2516409": 2})})
        self.assertEqual(series["2516409"][:4], [None, None, None, 1])
        self.assertEqual(series["5300108"][3], 0)
        self.assertIsNone(series[history.BOA_ESPERANCA][3])
        self.assertEqual(series[history.BOA_ESPERANCA][-2], 0)
        for code in (history.BOA_ESPERANCA, "9999999"):
            with self.assertRaises(ValueError):
                history.series(places, {"201612": Counter({code: 1})})

    def test_wrong_position_or_missing_footer_prevents_publication(self):
        archive = BytesIO()
        with ZipFile(archive, "w") as z:
            z.writestr("201612AGENCIAS.xls", b"placeholder")
        calamine = MagicMock()
        table = workbook(agency(1))
        table[6] = ["Posição:  31.12.2015"]
        workbook_mock = calamine.CalamineWorkbook.from_filelike.return_value
        workbook_mock.get_sheet_by_index.return_value.to_python.return_value = table
        with patch.dict(sys.modules, {"python_calamine": calamine}):
            read = lambda: history.read_table(archive.getvalue(), "201612", "agencias")
            with self.assertRaisesRegex(ValueError, "Posição"):
                read()
            table[6] = ["Posição:  30.12.2016"]
            self.assertEqual(read()[1], "2016-12-30")
            table.pop()
            with self.assertRaisesRegex(ValueError, "rodapé"):
                read()

    def test_cache_mismatch_is_not_published_or_silently_replaced(self):
        with tempfile.TemporaryDirectory() as cache, patch.object(history.requests, "get") as fetch:
            source = Path(cache) / "202611AGENCIAS.zip"
            source.write_bytes(b"invalid")
            with self.assertRaisesRegex(ValueError, "SHA-256"):
                history.load_source(Path(cache), "202611", "agencias", True, {"sha256": "0"*64})
            self.assertEqual(source.read_bytes(), b"invalid")
            fetch.assert_not_called()
