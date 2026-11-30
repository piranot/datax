#!/usr/bin/env python3
"""Runner DATAX Colab (protocolo datax-colab-v1): executa os 7 contratos formais de lib/math/catalog-contracts.ts.

Uso: python3 colab/datax_colab_runner.py --in <job.json|pasta_outbox> --out <result.json|pasta_inbox>
         [--hmac-env DATAX_COLAB_HMAC_SECRET] [--ambiente google-colab|local-batch]

- numpy/scipy/statsmodels são usados SÓ se já instalados (Colab); sem eles, implementação determinística em stdlib.
- Caminhos confinados com Path.resolve().is_relative_to(root.resolve()); escrita atômica (tmp + os.replace).
- Serialização canônica = json.dumps(sort_keys=True, separators=(",", ":"), ensure_ascii=False), com números
  formatados como no JavaScript (5.0 -> "5", 1e-7 -> "1e-7") para o sha256 coincidir com o do TypeScript.
- Lacuna (None) nunca vira zero.
"""
from __future__ import annotations

import argparse
import hashlib
import hmac
import json
import math
import os
import platform
import re
import shutil
import statistics
import sys
import time
import traceback
from datetime import datetime, timezone
from decimal import Decimal
from pathlib import Path

PROTOCOLO = "datax-colab-v1"
ID_JOB = re.compile(r"^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$")
MAX_BYTES = 256 * 1024 * 1024


class ErroContrato(Exception):
    """Entrada inválida ou execução impossível; `transiente` indica se vale retentar."""

    def __init__(self, codigo: str, mensagem: str, transiente: bool = False):
        super().__init__(mensagem)
        self.codigo, self.mensagem, self.transiente = codigo, mensagem, transiente


# ----------------------------------------------------------------- serialização canônica e hashes
def _num_js(x: float) -> str:
    """Number::toString do ECMAScript (o que JSON.stringify do Node produz)."""
    if isinstance(x, bool):
        raise TypeError("bool não é número")
    if isinstance(x, int):
        if abs(x) <= 2**53:
            return str(x)
        x = float(x)
    if not math.isfinite(x):
        raise ValueError("valor não finito (NaN/Infinity) não é serializável")
    if x == 0:
        return "0"
    if x.is_integer() and abs(x) < 2**53:
        return str(int(x))
    sinal = "-" if x < 0 else ""
    d = Decimal(repr(abs(x))).as_tuple()
    digitos = "".join(map(str, d.digits)).rstrip("0") or "0"
    k = len(digitos)
    n = len(d.digits) + d.exponent  # valor = 0.digitos * 10**n
    if k <= n <= 21:
        return sinal + digitos + "0" * (n - k)
    if 0 < n <= 21:
        return sinal + digitos[:n] + "." + digitos[n:]
    if -6 < n <= 0:
        return sinal + "0." + "0" * (-n) + digitos
    e = n - 1
    sexp = ("+" if e >= 0 else "-") + str(abs(e))
    return sinal + (digitos + "e" + sexp if k == 1 else digitos[0] + "." + digitos[1:] + "e" + sexp)


def serializar_canonico(v) -> str:
    if v is None:
        return "null"
    if v is True:
        return "true"
    if v is False:
        return "false"
    if isinstance(v, (int, float)):
        return _num_js(v)
    if isinstance(v, str):
        return json.dumps(v, ensure_ascii=False)
    if isinstance(v, (list, tuple)):
        return "[" + ",".join(serializar_canonico(x) for x in v) + "]"
    if isinstance(v, dict):
        return "{" + ",".join(json.dumps(str(k), ensure_ascii=False) + ":" + serializar_canonico(v[k]) for k in sorted(v, key=str)) + "}"
    raise TypeError(f"tipo não serializável: {type(v).__name__}")


def sha256_canonico(v) -> str:
    return hashlib.sha256(serializar_canonico(v).encode("utf-8")).hexdigest()


def assinar(job_id: str, metodo: str, sha_entrada: str, sha_saida, segredo: str) -> str:
    msg = f"{job_id}:{metodo}:{sha_entrada}:{sha_saida or ''}"
    return hmac.new(segredo.encode("utf-8"), msg.encode("utf-8"), hashlib.sha256).hexdigest()


# ----------------------------------------------------------------- utilitários numéricos
def _fin(x) -> bool:
    return isinstance(x, (int, float)) and not isinstance(x, bool) and math.isfinite(x)


def _exigir(cond: bool, msg: str) -> None:
    if not cond:
        raise ErroContrato("entrada-invalida", msg)


def _try_import(nome: str):
    try:
        return __import__(nome)
    except Exception:
        return None


def _lgamma(x: float) -> float:
    return math.lgamma(x)


def gama_inc_regularizada(a: float, x: float) -> float:
    """P(a, x) (gama incompleta regularizada inferior): série para x < a+1, fração contínua (Lentz) caso contrário."""
    if x <= 0:
        return 0.0
    gln = _lgamma(a)
    if x < a + 1:
        ap, soma, termo = a, 1.0 / a, 1.0 / a
        for _ in range(1000):
            ap += 1
            termo *= x / ap
            soma += termo
            if abs(termo) < abs(soma) * 1e-15:
                break
        return soma * math.exp(-x + a * math.log(x) - gln)
    tiny = 1e-300
    b = x + 1 - a
    c = 1 / tiny
    d = 1 / b
    h = d
    for i in range(1, 1000):
        an = -i * (i - a)
        b += 2
        d = an * d + b
        d = tiny if abs(d) < tiny else d
        c = b + an / c
        c = tiny if abs(c) < tiny else c
        d = 1 / d
        delta = d * c
        h *= delta
        if abs(delta - 1) < 1e-15:
            break
    return 1.0 - math.exp(-x + a * math.log(x) - gln) * h


def normal_inversa(p: float) -> float:
    """Φ⁻¹(p), algoritmo de Acklam (erro relativo < 1,15e-9) com um passo de refinamento de Halley."""
    a = [-3.969683028665376e01, 2.209460984245205e02, -2.759285104469687e02, 1.383577518672690e02, -3.066479806614716e01, 2.506628277459239e00]
    b = [-5.447609879822406e01, 1.615858368580409e02, -1.556989798598866e02, 6.680131188771972e01, -1.328068155288572e01]
    c = [-7.784894002430293e-03, -3.223964580411365e-01, -2.400758277161838e00, -2.549732539343734e00, 4.374664141464968e00, 2.938163982698783e00]
    d = [7.784695709041462e-03, 3.224671290700398e-01, 2.445134137142996e00, 3.754408661907416e00]
    if p <= 0:
        return -math.inf
    if p >= 1:
        return math.inf
    pl = 0.02425
    if p < pl:
        q = math.sqrt(-2 * math.log(p))
        x = (((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) / ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1)
    elif p > 1 - pl:
        q = math.sqrt(-2 * math.log(1 - p))
        x = -(((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) / ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1)
    else:
        q = p - 0.5
        r = q * q
        x = (((((a[0] * r + a[1]) * r + a[2]) * r + a[3]) * r + a[4]) * r + a[5]) * q / (((((b[0] * r + b[1]) * r + b[2]) * r + b[3]) * r + b[4]) * r + 1)
    e = 0.5 * math.erfc(-x / math.sqrt(2)) - p
    u = e * math.sqrt(2 * math.pi) * math.exp(x * x / 2)
    return x - u / (1 + x * u / 2)


# ----------------------------------------------------------------- #3 inferência ecológica (Goodman 1953 + Duncan–Davis 1953)
AVISO_FALACIA = ("Estimativa agregada por regressão ecológica de Goodman (1953), limitada pelos limites determinísticos de Duncan–Davis (1953) "
                 "(King, 1997, usa os mesmos limites); NÃO descreve o comportamento de eleitores individuais (falácia ecológica), "
                 "não implica causalidade e o intervalo não é a probabilidade de um voto individual.")


def _ols2(xs, ys):
    """V = β_b·X + β_w·(1−X) sem intercepto (Goodman). Devolve (β_b, β_w, var_b) ou None se o desenho for singular."""
    n = len(xs)
    sxx = sum(x * x for x in xs)
    sww = sum((1 - x) ** 2 for x in xs)
    sxw = sum(x * (1 - x) for x in xs)
    det = sxx * sww - sxw * sxw
    if n < 3 or abs(det) < 1e-12:
        return None
    sxy = sum(x * y for x, y in zip(xs, ys))
    swy = sum((1 - x) * y for x, y in zip(xs, ys))
    bb = (sww * sxy - sxw * swy) / det
    bw = (sxx * swy - sxw * sxy) / det
    sse = sum((y - bb * x - bw * (1 - x)) ** 2 for x, y in zip(xs, ys))
    sigma2 = sse / (n - 2)
    return bb, bw, sigma2 * sww / det


def inferencia_ecologica(e: dict) -> dict:
    secoes = e.get("secoes")
    _exigir(isinstance(secoes, list), "secoes deve ser lista")
    validas = []
    for s in secoes:
        vv, vc = s.get("votosValidos"), s.get("votosCandidato")
        _exigir(_fin(vv) and _fin(vc) and vv >= 0 and 0 <= vc <= max(vv, 0), f"seção {s.get('id')}: votos inválidos")
        if vv > 0:  # seção sem votos válidos é excluída (lacuna não vira zero)
            validas.append(s)
    _exigir(len(validas) >= 3, "menos de 3 seções com votos válidos")
    grupos = sorted({g for s in validas for g in s["perfilEntorno"]})
    _exigir(len(grupos) > 0, "perfilEntorno vazio")
    est = []
    for g in grupos:
        xs, ys, ns = [], [], []
        for s in validas:
            _exigir(g in s["perfilEntorno"], f"seção {s.get('id')} sem o grupo {g}")
            x = s["perfilEntorno"][g]
            _exigir(_fin(x) and 0 <= x <= 1, f"seção {s.get('id')}: fração do grupo {g} fora de [0,1]")
            xs.append(float(x)); ys.append(s["votosCandidato"] / s["votosValidos"]); ns.append(float(s["votosValidos"]))
        ntot = sum(ns)
        xbar = sum(n * x for n, x in zip(ns, xs)) / ntot
        vbar = sum(n * y for n, y in zip(ns, ys)) / ntot
        if xbar <= 0:
            continue  # grupo ausente no entorno: sem estimativa (nunca 0)
        # Duncan–Davis: V̄ = X̄·β_b + (1−X̄)·β_w com β ∈ [0,1]
        li = max(0.0, (vbar - (1 - xbar)) / xbar)
        ls = min(1.0, vbar / xbar)
        li, ls = min(li, ls), max(li, ls)
        fit = _ols2(xs, ys)
        if fit is None:
            prop, inf, sup = (li + ls) / 2, li, ls
        else:
            bb, _bw, var_b = fit
            prop = min(max(bb, li), ls)
            se = math.sqrt(max(var_b, 0.0))
            inf, sup = max(li, bb - 1.96 * se), min(ls, bb + 1.96 * se)
            inf, sup = min(inf, prop), max(sup, prop)
        est.append({"grupo": g, "proporcao": prop, "inferior": inf, "superior": sup})
    _exigir(len(est) > 0, "nenhum grupo estimável")
    return {"estimativas": est, "metodo": "goodman", "avisoFalaciaEcologica": AVISO_FALACIA}


# ----------------------------------------------------------------- #4 IVS / IDHM
def ivs_idhm(e: dict) -> dict:
    ind = e.get("indicadores")
    _exigir(isinstance(ind, dict), "indicadores deve ser objeto")
    chaves = ["ivsInfraestruturaUrbana", "ivsCapitalHumano", "ivsRendaTrabalho", "idhmLongevidade", "idhmEducacao", "idhmRenda"]
    for c in chaves:
        _exigir(_fin(ind.get(c)), f"indicador ausente ou inválido: {c}")
    ivs3 = [ind[c] for c in chaves[:3]]
    idhm3 = [ind[c] for c in chaves[3:]]
    _exigir(all(0 <= x <= 1 for x in ivs3), "dimensões do IVS devem estar em [0,1]")
    _exigir(all(0 < x <= 1 for x in idhm3), "dimensões do IDHM devem estar em (0,1]")
    return {
        "ivs": sum(ivs3) / 3,
        "ivsDimensoes": {"infraestruturaUrbana": ivs3[0], "capitalHumano": ivs3[1], "rendaTrabalho": ivs3[2]},
        "idhm": math.cbrt(idhm3[0] * idhm3[1] * idhm3[2]),
        "idhmDimensoes": {"longevidade": idhm3[0], "educacao": idhm3[1], "renda": idhm3[2]},
    }


# ----------------------------------------------------------------- #7 X-13ARIMA-SEATS (statsmodels) / decomposição clássica 2×m
def _decomposicao_classica(valores: list, m: int, transformacao: str):
    """Média móvel centrada 2×m + fatores sazonais normalizados. Devolve (dessaz, fatores[m], mult, diag, Q)."""
    n = len(valores)
    pesos = ([0.5] + [1.0] * (m - 1) + [0.5]) if m % 2 == 0 else [1.0] * m
    h = len(pesos) // 2
    tend = [None] * n
    for t in range(h, n - h):
        tend[t] = sum(p * valores[t - h + i] for i, p in enumerate(pesos)) / sum(pesos)
    idx = [t for t in range(n) if tend[t] is not None]
    positivo = all(v > 0 for v in valores) and all(tend[t] > 0 for t in idx)

    def sazonal(mult: bool):
        si = {t: (valores[t] / tend[t] if mult else valores[t] - tend[t]) for t in idx}
        por_pos = [[si[t] for t in idx if t % m == p] for p in range(m)]
        medias = [statistics.fmean(l) for l in por_pos]
        centro = statistics.fmean(medias)
        fat = [x / centro if mult else x - centro for x in medias]
        resid = [si[t] - (fat[t % m] if True else 0) for t in idx]
        return si, por_pos, fat, resid

    if transformacao == "log":
        _exigir(positivo, "transformação log exige série estritamente positiva")
        mult = True
    elif transformacao == "nenhuma":
        mult = False
    else:  # auto: escolhe o esquema de menor variância residual relativa
        mult = False
        if positivo:
            _, _, _, ra = sazonal(False)
            _, _, _, rm = sazonal(True)
            media_t = statistics.fmean(tend[t] for t in idx)
            mult = statistics.pvariance(rm) < statistics.pvariance(ra) / (media_t ** 2)
    si, por_pos, fat, _ = sazonal(mult)
    dessaz = [valores[t] / fat[t % m] if mult else valores[t] - fat[t % m] for t in range(n)]
    # componentes para diagnósticos (apenas t com tendência disponível)
    irr = {t: (si[t] / fat[t % m] if mult else si[t] - fat[t % m]) for t in idx}
    def delta(serie):
        ts = sorted(serie)
        return [((serie[b] / serie[a] - 1) if mult else serie[b] - serie[a]) for a, b in zip(ts, ts[1:]) if b == a + 1]
    dI = delta(irr)
    dC = delta({t: tend[t] for t in idx})
    dS = [((fat[(t + 1) % m] / fat[t % m] - 1) if mult else fat[(t + 1) % m] - fat[t % m]) for t in idx[:-1]]
    ss = lambda l: sum(x * x for x in l)
    tot = ss(dI) + ss(dC) + ss(dS)
    m1 = min(3.0, 3.0 * ss(dI) / tot) if tot > 0 else 0.0
    # participação da irregularidade na variância do componente sazonal-irregular (SI)
    sivals = [si[t] for t in idx]
    sst = sum((x - statistics.fmean(sivals)) ** 2 for x in sivals)
    sse = sum((si[t] - fat[t % m]) ** 2 for t in idx)
    m2 = min(3.0, 3.0 * sse / sst) if sst > 0 else 3.0
    # sazonalidade estável: razão de correlação (η²) das posições no SI; 3 = sem sazonalidade
    sstb = sum(len(l) * (statistics.fmean(l) - statistics.fmean(sivals)) ** 2 for l in por_pos)
    m7 = min(3.0, 3.0 * (1 - sstb / sst)) if sst > 0 else 3.0
    diag = {"proxy_M1_irregular_vs_variacao": m1, "proxy_M2_irregular_no_SI": m2, "proxy_M7_sazonalidade_estavel": m7}
    return dessaz, fat, mult, diag, (m1 + m2 + m7) / 3


def _x13_statsmodels(serie: list, m: int, transformacao: str):
    """Usa statsmodels/x13as só se disponíveis; qualquer falha devolve None (cai no fallback)."""
    try:
        import pandas as pd  # type: ignore
        from statsmodels.tsa.x13 import x13_arima_analysis  # type: ignore
        datas = [p["data"][:7] for p in serie]
        idx = pd.PeriodIndex(datas, freq="M" if m == 12 else "Q") if m == 12 else pd.period_range(start=datas[0], periods=len(datas), freq="Q")
        y = pd.Series([float(p["valor"]) for p in serie], index=idx.to_timestamp())
        log = True if transformacao == "log" else (False if transformacao == "nenhuma" else None)
        r = x13_arima_analysis(y, log=log, outlier=True, trading=False, freq="M" if m == 12 else "Q", print_stdout=False)
        txt = str(getattr(r, "results", ""))
        q = re.search(r"\bQ\s*(?:\(without M2\))?\s*[=:]?\s*([0-9]+\.[0-9]+)", txt)
        ms = {f"M{i}": float(v) for i, v in re.findall(r"\bM(\d{1,2})\s*[=:]?\s*([0-9]+\.[0-9]+)", txt)}
        modelo = re.search(r"\(\d+\s+\d+\s+\d+\)\(\d+\s+\d+\s+\d+\)", txt)
        if not q or not ms or not modelo:
            return None
        sa = [float(v) for v in r.seasadj.tolist()]
        sf = [float(v) for v in r.seasonal.tolist()]
        if len(sa) != len(serie) or len(sf) < m or not all(math.isfinite(v) for v in sa + sf[:m]):
            return None
        return sa, sf[:m], "X-13ARIMA-SEATS (x13as via statsmodels) " + modelo.group(0), {f"M{k}".replace("MM", "M"): v for k, v in ms.items()}, float(q.group(1))
    except Exception:
        return None


def x13_arima_seats(e: dict) -> dict:
    serie, m, transf = e.get("serie"), e.get("periodo"), e.get("transformacao", "auto")
    _exigir(isinstance(serie, list) and m in (12, 4) and transf in ("auto", "log", "nenhuma"), "serie/periodo/transformacao inválidos")
    _exigir(len(serie) >= 3 * m, f"série curta: mínimo {3 * m} observações")
    _exigir(all(_fin(p.get("valor")) and isinstance(p.get("data"), str) for p in serie), "pontos da série inválidos (lacuna não vira zero)")
    datas = [p["data"] for p in serie]
    _exigir(datas == sorted(datas) and len(set(datas)) == len(datas), "datas fora de ordem ou duplicadas")
    valores = [float(p["valor"]) for p in serie]
    r = _x13_statsmodels(serie, m, transf) if (_try_import("statsmodels") and shutil.which("x13as")) else None
    if r:
        sa, fat, modelo, diag, q = r
    else:
        sa, fat, mult, diag, q = _decomposicao_classica(valores, m, transf)
        modelo = (f"fallback sem regARIMA: decomposição clássica {'multiplicativa' if mult else 'aditiva'} (média móvel centrada 2×{m}); "
                  "M/Q são aproximações próprias do fallback, não os diagnósticos oficiais do X-13")
    return {"dessazonalizada": [{"data": d, "valor": v} for d, v in zip(datas, sa)], "fatoresSazonais": fat, "modeloArima": modelo, "diagnosticosM": diag, "qualidadeQ": q}


# ----------------------------------------------------------------- #8 SPI / ETCCDI
_MES = re.compile(r"^(\d{4})-(0[1-9]|1[0-2])$")


def _classe_spi(v):
    if v is None:
        return "indisponivel"
    if v >= 2.0: return "extremamente úmido"
    if v >= 1.5: return "muito úmido"
    if v >= 1.0: return "moderadamente úmido"
    if v > -1.0: return "normal"
    if v > -1.5: return "moderadamente seco"
    if v > -2.0: return "severamente seco"
    return "extremamente seco"


def _gama_thom(x: list):
    """MLE aproximado de Thom (1958): A = ln(x̄) − média(ln x); α = (1+√(1+4A/3))/(4A); β = x̄/α."""
    mu = statistics.fmean(x)
    a_ = math.log(mu) - statistics.fmean(math.log(v) for v in x)
    if a_ <= 0:
        return None
    alfa = (1 + math.sqrt(1 + 4 * a_ / 3)) / (4 * a_)
    return alfa, mu / alfa


def _ajuste_gama(x: list):
    """(cdf, rotulo) para amostra positiva; scipy.stats.gamma (MLE, loc=0) se disponível."""
    try:
        from scipy import stats  # type: ignore
        a, loc, b = stats.gamma.fit(x, floc=0)
        return (lambda v: float(stats.gamma.cdf(v, a, loc=0, scale=b))), "scipy"
    except Exception:
        pass
    p = _gama_thom(x)
    if p is None:
        return None, "thom"
    alfa, beta = p
    return (lambda v: gama_inc_regularizada(alfa, v / beta)), "thom"


def _prox_mes(ym: str, k: int) -> str:
    y, m = int(ym[:4]), int(ym[5:7])
    t = y * 12 + (m - 1) + k
    return f"{t // 12:04d}-{t % 12 + 1:02d}"


def spi_etccdi(e: dict) -> dict:
    serie, esc, ref = e.get("chuvaMensalMm"), e.get("escalaMeses"), e.get("periodoReferencia")
    _exigir(isinstance(serie, list) and esc in (1, 3, 6, 12) and isinstance(ref, dict), "entrada SPI inválida")
    dados = {}
    for p in serie:
        mes, mm = p.get("mes"), p.get("mm")
        _exigir(isinstance(mes, str) and _MES.match(mes), f"mês inválido: {mes}")
        _exigir(mes not in dados, f"mês duplicado: {mes}")
        _exigir(mm is None or (_fin(mm) and mm >= 0), f"chuva inválida em {mes}")
        dados[mes] = mm
    ini, fim = ref.get("inicio"), ref.get("fim")
    _exigir(isinstance(ini, str) and isinstance(fim, str) and _MES.match(ini) and _MES.match(fim) and ini <= fim, "periodoReferencia inválido")
    # acumulado em esc meses terminando no mês t; qualquer lacuna na janela => None
    acum = {}
    for mes in dados:
        jan = [_prox_mes(mes, -i) for i in range(esc)]
        acum[mes] = sum(dados[j] for j in jan) if all(dados.get(j) is not None for j in jan) else None
    ref_validos = [mes for mes in dados if ini <= mes <= fim and acum[mes] is not None]
    _exigir(len(ref_validos) >= 360, "período de referência com menos de 360 meses válidos (nMinimo da ficha)")
    ajustes = {}
    for cal in range(1, 13):
        am = [acum[mes] for mes in ref_validos if int(mes[5:7]) == cal]
        if len(am) < 30:  # WMO: ≥ 30 anos por mês do calendário
            ajustes[cal] = None
            continue
        pos = [v for v in am if v > 0]
        q = (len(am) - len(pos)) / len(am)
        cdf = _ajuste_gama(pos) if len(pos) >= 2 else (None, "")
        ajustes[cal] = (q, cdf[0]) if cdf[0] else None
    saida = []
    for p in serie:
        mes, valor = p["mes"], None
        a = acum[mes]
        aj = ajustes[int(mes[5:7])]
        if a is not None and aj is not None:
            q, cdf = aj
            h = q if a == 0 else q + (1 - q) * cdf(a)
            valor = max(-6.0, min(6.0, normal_inversa(min(max(h, 1e-9), 1 - 1e-9))))
        saida.append({"mes": mes, "valor": valor, "classe": _classe_spi(valor)})
    # Rx1day, CDD e R95p exigem precipitação DIÁRIA; o contrato só traz totais mensais. Nunca estimar nem trocar por máximo mensal.
    return {"spi": saida, "rx1dayMm": None, "cdd": None, "r95pMm": None}


# ----------------------------------------------------------------- #9 dinamismo / #19 capacidade de saúde
def dinamismo_economico(e: dict) -> dict:
    at, ab, fe = e.get("empresasAtivas"), e.get("empresasAbertas"), e.get("empresasFechadas")
    _exigir(all(_fin(x) for x in (at, ab, fe)) and at > 0 and ab >= 0 and fe >= 0, "empresas ativas deve ser > 0; abertas/fechadas ≥ 0")
    return {"natalidadePct": ab / at * 100, "mortalidadePct": fe / at * 100, "saldoLiquido": ab - fe}


def capacidade_saude(e: dict) -> dict:
    l, md, pop = e.get("leitosSus"), e.get("medicos"), e.get("populacao")
    _exigir(all(_fin(x) for x in (l, md, pop)) and pop > 0 and l >= 0 and md >= 0, "população deve ser > 0; leitos/médicos ≥ 0")
    return {"leitosPorMilHab": l / pop * 1000, "medicosPorMilHab": md / pop * 1000}


# ----------------------------------------------------------------- #10 cidades similares (z-score + Ward)
def _ward_puro(z: list):
    """Ward exato por Lance–Williams sobre distâncias² (inicial = euclidiana²). Devolve [(i, j, altura)] com índices de cluster tipo scipy."""
    n = len(z)
    d2 = {}
    for i in range(n):
        for j in range(i + 1, n):
            d2[(i, j)] = sum((a - b) ** 2 for a, b in zip(z[i], z[j]))
    ativos = {i: 1 for i in range(n)}
    chave = lambda a, b: (a, b) if a < b else (b, a)
    merges, prox = [], n
    while len(ativos) > 1:
        melhor = None
        ids = sorted(ativos)
        for ai, a in enumerate(ids):
            for b in ids[ai + 1:]:
                v = d2[(a, b)]
                if melhor is None or v < melhor[0] - 1e-15:
                    melhor = (v, a, b)
        v, a, b = melhor
        na, nb = ativos.pop(a), ativos.pop(b)
        for c, nc in ativos.items():
            dac, dbc = d2.pop(chave(a, c)), d2.pop(chave(b, c))
            d2[chave(prox, c)] = ((nc + na) * dac + (nc + nb) * dbc - nc * v) / (nc + na + nb)
        d2.pop((a, b))
        ativos[prox] = na + nb
        merges.append((a, b, math.sqrt(max(v, 0.0))))
        prox += 1
    # alturas de Ward são monotônicas; força não-decrescência contra ruído de ponto flutuante
    out, topo = [], 0.0
    for a, b, h in merges:
        topo = max(topo, h)
        out.append((a, b, topo))
    return out


def _ward_scipy(z: list):
    try:
        import numpy as np  # type: ignore
        from scipy.cluster.hierarchy import linkage  # type: ignore
        L = linkage(np.asarray(z, dtype=float), method="ward")
        return [(int(r[0]), int(r[1]), float(r[2])) for r in L]
    except Exception:
        return None


def cidades_similares(e: dict) -> dict:
    mun, k = e.get("municipios"), e.get("k")
    _exigir(isinstance(mun, list) and isinstance(k, int) and not isinstance(k, bool), "municipios/k inválidos")
    n = len(mun)
    _exigir(1 <= k <= n, "k deve estar entre 1 e o número de municípios")
    codigos = [m.get("codigo") for m in mun]
    _exigir(all(isinstance(c, str) and c for c in codigos) and len(set(codigos)) == n, "códigos ausentes ou duplicados")
    vars_ = sorted(mun[0].get("variaveis", {}))
    _exigir(len(vars_) > 0, "sem variáveis")
    for m in mun:  # variável ausente nunca vira zero nem média: entrada rejeitada
        _exigir(sorted(m.get("variaveis", {})) == vars_ and all(_fin(m["variaveis"][v]) for v in vars_), f"município {m.get('codigo')}: variáveis ausentes/inválidas")
    cols = [[float(m["variaveis"][v]) for m in mun] for v in vars_]
    zc = []
    for col in cols:
        mu = statistics.fmean(col)
        s = statistics.stdev(col) if n > 1 else 0.0
        zc.append([0.0 if s == 0 else max(-3.0, min(3.0, (x - mu) / s)) for x in col])  # winsorização ±3
    z = [[zc[j][i] for j in range(len(vars_))] for i in range(n)]
    L = _ward_scipy(z) if n > 1 else []
    if L is None or (n > 1 and len(L) != n - 1):
        L = _ward_puro(z)
    # corta o dendrograma em k grupos (primeiras n−k fusões)
    membros = {i: [i] for i in range(n)}
    for idx, (a, b, _h) in enumerate(L[: n - k]):
        membros[n + idx] = membros.pop(a) + membros.pop(b)
    grupos = sorted((sorted(v) for v in membros.values()), key=lambda l: l[0])
    out_grupos = [{"grupo": gi + 1, "municipios": [codigos[i] for i in g]} for gi, g in enumerate(grupos)]
    viz = {}
    for i in range(n):
        ds = sorted((sum((a - b) ** 2 for a, b in zip(z[i], z[j])), j) for j in range(n) if j != i)
        viz[codigos[i]] = [codigos[j] for _d, j in ds[:10]]
    return {"grupos": out_grupos, "vizinhos": viz, "distanciasWard": [h for _a, _b, h in L]}


EXECUTORES = {
    "inferencia-ecologica": inferencia_ecologica, "ivs-idhm": ivs_idhm, "x13-arima-seats": x13_arima_seats, "spi-etccdi": spi_etccdi,
    "dinamismo-economico": dinamismo_economico, "cidades-similares": cidades_similares, "capacidade-saude": capacidade_saude,
}


# ----------------------------------------------------------------- E/S segura
def _confinar(raiz: Path, alvo: Path) -> Path:
    r = raiz.resolve()
    a = alvo.resolve()
    if not (a == r or a.is_relative_to(r)):
        raise PermissionError(f"caminho fora do diretório permitido: {alvo}")
    return a


def gravar_atomico(destino: Path, conteudo: str) -> None:
    destino.parent.mkdir(parents=True, exist_ok=True)
    tmp = destino.with_name(f"{destino.name}.{os.getpid()}.{os.urandom(4).hex()}.tmp")
    try:
        with open(tmp, "w", encoding="utf-8") as f:
            f.write(conteudo)
            f.flush()
            os.fsync(f.fileno())
        os.replace(tmp, destino)
    except BaseException:
        try:
            tmp.unlink()
        except OSError:
            pass
        raise


def _acelerador() -> str:
    if os.environ.get("COLAB_TPU_ADDR"):
        return "TPU"
    if os.environ.get("COLAB_GPU") not in (None, "", "0") or shutil.which("nvidia-smi"):
        return "GPU"
    return "CPU"


def _agora() -> datetime:
    return datetime.now(timezone.utc)


def _iso(d: datetime) -> str:
    return d.strftime("%Y-%m-%dT%H:%M:%S.") + f"{d.microsecond // 1000:03d}Z"


def processar_job(job: dict, ambiente: str, segredo: str | None) -> dict:
    inicio, t0 = _agora(), time.monotonic()
    base = {"protocolo": PROTOCOLO, "jobId": job.get("jobId"), "metodoId": job.get("metodoId"), "versaoContrato": job.get("versaoContrato"), "sha256Entrada": job.get("sha256Entrada")}
    saida, erro = None, None
    try:
        if job.get("protocolo") != PROTOCOLO:
            raise ErroContrato("protocolo-invalido", f"protocolo {job.get('protocolo')!r}, esperado {PROTOCOLO}")
        if not isinstance(job.get("jobId"), str) or not ID_JOB.match(job["jobId"]):
            raise ErroContrato("job-invalido", "jobId inválido")
        if job.get("metodoId") not in EXECUTORES:
            raise ErroContrato("metodo-desconhecido", f"metodoId {job.get('metodoId')!r}")
        if sha256_canonico(job.get("entrada")) != job.get("sha256Entrada"):
            raise ErroContrato("hash-entrada-divergente", "sha256Entrada não confere com a entrada recebida (job adulterado ou corrompido)")
        saida = EXECUTORES[job["metodoId"]](job["entrada"])
        sha_saida = sha256_canonico(saida)
    except ErroContrato as ex:
        erro, sha_saida, saida = {"codigo": ex.codigo, "mensagem": ex.mensagem, "transiente": ex.transiente}, None, None
    except (MemoryError, TimeoutError, OSError) as ex:
        erro, sha_saida, saida = {"codigo": "recurso-indisponivel", "mensagem": f"{type(ex).__name__}: {ex}"[:500], "transiente": True}, None, None
    except Exception as ex:  # noqa: BLE001 — erro inesperado nunca derruba o lote
        traceback.print_exc(file=sys.stderr)
        erro, sha_saida, saida = {"codigo": "erro-inesperado", "mensagem": f"{type(ex).__name__}: {ex}"[:500], "transiente": False}, None, None
    fim = _agora()
    ret = {
        **base, "sha256Saida": sha_saida, "statusExecucao": "erro" if erro else "concluido",
        "telemetria": {"inicioEm": _iso(inicio), "fimEm": _iso(fim), "duracaoMs": int((time.monotonic() - t0) * 1000), "ambiente": ambiente, "pythonVersao": platform.python_version(), "acelerador": _acelerador()},
        "saida": saida,
    }
    if erro:
        ret["erroRemoto"] = erro
    if segredo and isinstance(base["jobId"], str):
        ret["hmacAssinatura"] = assinar(str(base["jobId"]), str(base["metodoId"]), str(base["sha256Entrada"]), sha_saida, segredo)
    return ret


def _ler_json(p: Path) -> dict:
    if p.stat().st_size > MAX_BYTES:
        raise ValueError(f"arquivo grande demais: {p.name}")
    def recusa(c):
        raise ValueError(f"constante JSON inválida: {c}")
    with open(p, "r", encoding="utf-8") as f:
        return json.load(f, parse_constant=recusa)


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(description="Runner DATAX Colab (datax-colab-v1)")
    ap.add_argument("--in", dest="entrada", required=True, help="job.json ou pasta outbox")
    ap.add_argument("--out", dest="saida", required=True, help="result.json ou pasta inbox")
    ap.add_argument("--hmac-env", default="DATAX_COLAB_HMAC_SECRET", help="nome da variável de ambiente com o segredo HMAC (opcional)")
    ap.add_argument("--ambiente", choices=["google-colab", "local-batch"], default="local-batch")
    a = ap.parse_args(argv)
    segredo = os.environ.get(a.hmac_env) or None
    pin, pout = Path(a.entrada), Path(a.saida)
    if pin.is_dir():
        raiz_in = pin.resolve()
        jobs = [_confinar(raiz_in, f) for f in sorted(raiz_in.glob("*.job.json"))]
        raiz_out = pout.resolve()
        destino_de = lambda jid: _confinar(raiz_out, raiz_out / f"{jid}.result.json")
        if pout.suffix == ".json" or (pout.exists() and not pout.is_dir()):
            print("--out deve ser uma pasta quando --in é pasta", file=sys.stderr)
            return 2
    else:
        raiz_in = pin.resolve().parent
        jobs = [_confinar(raiz_in, pin)]
        if pout.is_dir() or pout.suffix != ".json":
            raiz_out = pout.resolve()
            destino_de = lambda jid: _confinar(raiz_out, raiz_out / f"{jid}.result.json")
        else:
            raiz_out = pout.resolve().parent
            destino_de = lambda jid: _confinar(raiz_out, pout)
    falhas = 0
    for arq in jobs:
        try:
            job = _ler_json(arq)
        except Exception as ex:  # noqa: BLE001
            print(f"{arq.name}: ilegível ({ex})", file=sys.stderr)
            falhas += 1
            continue
        jid = job.get("jobId") if isinstance(job, dict) else None
        if not isinstance(jid, str) or not ID_JOB.match(jid):
            print(f"{arq.name}: jobId inválido", file=sys.stderr)
            falhas += 1
            continue
        ret = processar_job(job, a.ambiente, segredo)
        gravar_atomico(destino_de(jid), serializar_canonico(ret) + "\n")
        print(json.dumps({"jobId": jid, "metodoId": ret["metodoId"], "status": ret["statusExecucao"], "sha256Saida": ret["sha256Saida"], "assinado": "hmacAssinatura" in ret}, ensure_ascii=False))
        if ret["statusExecucao"] == "erro":
            falhas += 1
    return 1 if falhas else 0


if __name__ == "__main__":
    sys.exit(main())
