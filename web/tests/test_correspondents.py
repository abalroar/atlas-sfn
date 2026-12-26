import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "tools"))
from export_correspondents import register, selection


class Correspondents(unittest.TestCase):
    towns = {"1000001": {"uf": "TO"}}
    row = dict(MunicipioIBGE="1000001", UF="TO", Posicao="24/12/2026", Ordem="000001",
               CnpjContratante="00000000", CnpjCorrespondente="01234567",
               ServicosCorrespondentes="Inc. II, Inc. III", NomeContratante="BB")

    def test_missing_is_not_zero(self):
        series = {"periods": ["201612", "202611"], "agencies": {"a": [0, 0], "b": [None, 0], "c": [1, 0]},
                  "posts": {"a": [1, 0], "b": [1, 0], "c": [1, None]}}
        self.assertEqual(selection(series), {"a"})

    def test_services_must_be_on_same_record(self):
        rows = [dict(self.row, Ordem=str(i), ServicosCorrespondentes=service)
                for i, service in enumerate(["Inc. II", "Inc. III", "Inc. VIII", "Inc. II, Inc. III"])]
        totals, _ = register(rows, self.towns)
        self.assertEqual(totals["1000001"], dict(records=4, both=1, companies=1,
                                                  banks={"00000000": "BB"}, addresses=[]))

    def test_missing_duplicate_wrong_state_and_wrong_date(self):
        for rows in ([], [self.row, self.row], [dict(self.row, UF="PA")], [dict(self.row, Posicao="30/11/2026")]):
            with self.subTest(rows=rows), self.assertRaises(ValueError):
                register(rows, self.towns)
