"""Ritmo do mês: transações Pix liquidadas por dia, nos 13 meses completos mais recentes.

Entrada: raw/pix-diario.json (Olinda SPI, PixLiquidadosAtual; Quantidade = transações liquidadas no dia)
Saída: data/pix-ritmo.json, com a quantidade de cada dia por mês, o 5º dia útil e o dia de maior movimento.

O Atlas conta os sábados e exclui domingos, feriados nacionais e Sexta-feira Santa.
Se o 5º dia útil não tiver expediente bancário, a referência recua até o dia bancário anterior.
Um mês com algum dia ausente fica fora.
"""
import calendar
import datetime as dt
import json
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
MONTHS = 13


def easter(year):
    a, b, c = year % 19, year // 100, year % 100
    d, e, f = b // 4, b % 4, (b + 8) // 25
    g = (b - f + 1) // 3
    h = (19 * a + b - d - g + 15) % 30
    i, k = c // 4, c % 4
    l = (32 + 2 * e + 2 * i - h - k) % 7
    m = (a + 11 * h + 22 * l) // 451
    return dt.date(year, (h + l - 7 * m + 114) // 31, (h + l - 7 * m + 114) % 31 + 1)


def national_holidays(year):
    """Feriados nacionais (Lei 662/1949 e posteriores) e Sexta-feira Santa."""
    days = {dt.date(year, m, d) for m, d in [(1, 1), (4, 21), (5, 1), (9, 7), (10, 12), (11, 2), (11, 15), (12, 25)]}
    if year >= 2024:
        days.add(dt.date(year, 11, 20))
    days.add(easter(year) - dt.timedelta(days=2))
    return days


def bank_holidays(year):
    """Dias sem expediente bancário: os nacionais, Carnaval (segunda e terça) e Corpus Christi."""
    e = easter(year)
    return national_holidays(year) | {e - dt.timedelta(days=48), e - dt.timedelta(days=47), e + dt.timedelta(days=60)}


def payday(year, month):
    count, day = 0, dt.date(year, month, 1)
    while True:
        if day.weekday() != 6 and day not in national_holidays(year):
            count += 1
            if count == 5:
                break
        day += dt.timedelta(days=1)
    while day.weekday() >= 5 or day in bank_holidays(day.year):
        day -= dt.timedelta(days=1)
    return day


def main():
    rows = json.loads((ROOT / "raw/pix-diario.json").read_text())["value"]
    daily = {dt.date.fromisoformat(r["Data"]): r["Quantidade"] for r in rows if r.get("Quantidade") is not None}
    last = max(daily)
    complete = []
    for year, month in sorted({(d.year, d.month) for d in daily}):
        size = calendar.monthrange(year, month)[1]
        days = [daily.get(dt.date(year, month, n)) for n in range(1, size + 1)]
        if None in days:
            continue
        complete.append((year, month, days))
    if not complete:
        raise ValueError("A série do SPI não tem nenhum mês completo.")
    months, hits = [], 0
    for year, month, days in complete[-MONTHS:]:
        pay = payday(year, month)
        assert (pay.year, pay.month) == (year, month)
        peak = max(range(len(days)), key=lambda i: days[i]) + 1
        hits += peak == pay.day
        months.append({"ym": year * 100 + month, "days": days, "payday": pay.day, "peak": peak})
    result = {
        "source": "BCB · SPI, Pix liquidados por dia (PixLiquidadosAtual)",
        "position": last.isoformat(),
        "months": months,
        "facts": {"paydayIsPeak": hits, "months": len(months)},
    }
    (ROOT / "data/pix-ritmo.json").write_text(json.dumps(result, separators=(",", ":")))
    print(len(months), "meses;", months[0]["ym"], "a", months[-1]["ym"], "; data ajustada coincidiu com o pico em", hits)


if __name__ == "__main__":
    main()
