"""Testes do calendário e da série diária de Pix sem acesso à rede."""
import calendar
from datetime import date
from importlib.util import module_from_spec, spec_from_file_location
import json
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch


ROOT = Path(__file__).resolve().parents[2]
EXPLORER = ROOT / "experiments/atlas-explorer"
spec = spec_from_file_location("pix_ritmo", EXPLORER / "pipeline/10_pix_ritmo.py")
pix = module_from_spec(spec)
spec.loader.exec_module(pix)


class PixRitmo(unittest.TestCase):
    def test_payday_counts_saturdays_and_adjusts_to_previous_banking_day(self):
        self.assertEqual(pix.payday(2026, 9), date(2026, 9, 4))  # Sábado, dia 5.
        self.assertEqual(pix.payday(2026, 1), date(2026, 1, 7))  # Feriado, sábado e domingo.

    def test_incomplete_months_are_excluded_and_zero_is_preserved(self):
        rows = [
            {"Data": date(2026, month, day).isoformat(), "Quantidade": 100 if day == 4 else 0}
            for month, size in [(9, 30), (10, 31), (11, 30), (12, 24)]
            for day in range(1, size + 1)
        ]
        rows[31]["Quantidade"] = None  # 2 de outubro.
        with TemporaryDirectory() as tmp, patch.object(pix, "ROOT", Path(tmp)):
            (pix.ROOT / "raw").mkdir()
            (pix.ROOT / "data").mkdir()
            (pix.ROOT / "raw/pix-diario.json").write_text(json.dumps({"value": rows}))
            pix.main()
            data = json.loads((pix.ROOT / "data/pix-ritmo.json").read_text())
        self.assertEqual(data["position"], "2026-12-24")
        self.assertEqual([m["ym"] for m in data["months"]], [202609, 202611])
        self.assertEqual(data["months"][0]["days"][:4], [0, 0, 0, 100])
        self.assertEqual(data["facts"], {"months": 2, "paydayIsPeak": 1})

    def test_published_series_matches_generator_output_and_daily_peaks(self):
        public = (ROOT / "web/public/data/territorio/pix-ritmo.json").read_bytes()
        self.assertEqual(public, (EXPLORER / "data/pix-ritmo.json").read_bytes())
        data = json.loads(public)
        months = data["months"]
        self.assertEqual(len(months), 13)
        self.assertEqual([m["ym"] for m in months], sorted({m["ym"] for m in months}))
        hits = 0
        for row in months:
            with self.subTest(ym=row["ym"]):
                year, month = divmod(row["ym"], 100)
                days = row["days"]
                self.assertEqual(len(days), calendar.monthrange(year, month)[1])
                self.assertTrue(all(type(v) is int and v >= 0 for v in days))
                self.assertEqual(row["payday"], pix.payday(year, month).day)
                self.assertEqual(row["peak"], days.index(max(days)) + 1)
                hits += row["payday"] == row["peak"]
        self.assertEqual(data["facts"], {"months": len(months), "paydayIsPeak": hits})
