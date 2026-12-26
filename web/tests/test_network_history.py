"""Validate the published agency and PA groups without source workbooks."""
import json
from pathlib import Path
import sys
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "tools"))
import export_network_history as network


class NetworkHistory(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.series = json.loads(network.history.OUTPUT.read_bytes())
        cls.groups = json.loads(network.OUTPUT.read_bytes())

    def test_each_transition_is_covered_including_reopenings(self):
        for kind, city, dates in (("posts", "2911204", ["201812", "202412"]),
                                  ("agencies", "3164209", ["201612", "202012"])):
            with self.subTest(kind=kind):
                self.check_transitions(kind, city, dates)

    def check_transitions(self, kind, city, dates):
        periods = self.series["periods"]
        expected = {(periods[i], code): n for code, values in self.series[kind].items()
                    for i, n in enumerate(values[:-1]) if n and values[i + 1] == 0}
        observed = {}
        for period, cities in self.groups[kind].items():
            i = periods.index(period)
            for code, groups in cities.items():
                self.assertTrue(groups)
                self.assertEqual(len({tuple(row[:3]) for row in groups}), len(groups))
                for base, name, subtype, count in groups:
                    self.assertRegex(base, r"^[0-9]{8}$")
                    self.assertTrue(name.strip())
                    if kind == "agencies":
                        self.assertEqual(subtype, "Agência")
                    else:
                        self.assertRegex(subtype, "^[A-Z]{3}$")
                    self.assertIs(type(count), int)
                    self.assertGreater(count, 0)
                observed[period, code] = sum(row[3] for row in groups)
                if kind == "posts":
                    self.assertEqual(sum(row[3] for row in groups if row[2] == "PAC"),
                                     self.series["cooperatives"][code][i])
        self.assertEqual(observed, expected)
        self.assertEqual([period for period, code in observed if code == city], dates)

    def test_last_snapshot_can_cover_two_distinct_banks(self):
        self.assertEqual(self.groups["agencies"]["201612"]["4215653"], [
            ["00000000", "BANCO DO BRASIL S.A.", "Agência", 1],
            ["60746948", "BANCO BRADESCO S.A.", "Agência", 1],
        ])

    def test_bradesco_in_the_last_positive_snapshot_of_the_2016_cohort(self):
        periods = self.series["periods"]
        start, end = periods.index("201612"), periods.index("202611")
        cohort, bradesco = set(), set()
        for code, values in self.series["posts"].items():
            agencies = self.series["agencies"][code]
            if (agencies[start] != 0 or not values[start]
                    or agencies[end] != 0 or values[end] != 0):
                continue
            cohort.add(code)
            last = max(i for i in range(start, end) if values[i])
            groups = self.groups["posts"][periods[last]][code]
            if groups and all(base == "60746948" and kind == "PAA"
                              for base, _, kind, _ in groups):
                bradesco.add(code)
        self.assertEqual((len(cohort), len(bradesco)), (644, 615))
        self.assertEqual(self.groups["posts"]["202412"]["2900108"],
                         [["60746948", "BANCO BRADESCO S.A.", "PAA", 1]])
        self.assertEqual(self.groups["posts"]["202512"]["2930758"],
                         [["60746948", "BANCO BRADESCO S.A.", "PAA", 1]])

    def test_grouping_preserves_cnpj_leading_zeros_and_counts(self):
        index = network.history.MunicipalityIndex({"2900108": {"uf": "BA", "name": "Abaíra"}})
        row = [0.0, "BANCO DO BRASIL S.A. ", "Banco Múltiplo"] + [""] * 6
        row.extend(["ABAIRA", "BA", "", "", "Posto - PAA"])
        table = [[] for _ in range(10)] + [row, row, ["FONTE: UNICAD"]]
        groups = network.groups_before_zero("201612", table, index, {"2900108": 2}, "posts")
        self.assertEqual(groups["2900108"], [["00000000", "BANCO DO BRASIL S.A.", "PAA", 2]])
        with self.assertRaisesRegex(ValueError, "divergentes"):
            network.groups_before_zero("201612", table, index, {"2900108": 1}, "posts")

    def test_agency_scope_and_historical_segment_name(self):
        index = network.history.MunicipalityIndex({"2900108": {"uf": "BA", "name": "Abaíra"}})
        bb = [0.0, 100, 1, "BANCO DO BRASIL S.A. ", "Banco do Brasil - Banco Múltiplo"]
        other = ["12.345.678", 100, 1, "Outra instituição", "Banco de Câmbio"]
        table = [[] for _ in range(10)] + [r + [""] * 7 + ["ABAIRA", "BA"] for r in (bb, other)]
        groups = network.groups_before_zero("201312", table, index, {"2900108": 1}, "agencies")
        self.assertEqual(groups["2900108"], [["00000000", "BANCO DO BRASIL S.A.", "Agência", 1]])
