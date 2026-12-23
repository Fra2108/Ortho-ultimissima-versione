# Autopsia Cut — componente valvola 2

Dati diagnostici, non speedup end-to-end. Nessun bypass attivato. Famiglie principali disgiunte; composizione dei candidati e dettagli numerici disponibili nei JSON.

La sensibilità fuzzy significa variazione dei descrittori nelle prove a 0 e 2× il valore normale. Le tangenti quasi parallele sono indizi locali: non provano coincidenza su un intervallo. I casi non sondati restano sconosciuti.

## all

672 Cut, 22.008 s, 100.00% del costo totale. Le prime due famiglie coprono 76.40% del costo totale.

| Famiglia | N | Wall s | Mediana s | % costo totale | Candidati min/med/max | Fuzzy sensibili/sondati | Indizi tangenti |
|---|---:|---:|---:|---:|---|---:|---:|
| BSplineCurve degree=3 nonrational many-knots(>=9) nonperiodic / PARTIAL | 45 | 11.834 | 0.2796 | 53.77 | [1, 6, 22] | 44/44 | 44 |
| BSplineCurve degree=3 nonrational many-knots(>=9) nonperiodic / SPLIT_NO_LOSS | 79 | 4.980 | 0.0025 | 22.63 | [1, 4, 9] | 28/30 | 27 |
| BSplineCurve degree=3 nonrational many-knots(>=9) nonperiodic / SINGLE_NO_LOSS | 95 | 3.212 | 0.0339 | 14.60 | [1, 2, 9] | 6/29 | 27 |
| BSplineCurve degree=4 nonrationalfew-knots(<9) nonperiodic / FULL | 8 | 0.367 | 0.0453 | 1.67 | [9, 10.0, 10] | 0/1 | 1 |
| BSplineCurve degree=4 nonrationalfew-knots(<9) nonperiodic / SINGLE_NO_LOSS | 8 | 0.355 | 0.0441 | 1.61 | [4, 4.0, 5] | 0/2 | 2 |
| BSplineCurve degree=3 nonrationalfew-knots(<9) nonperiodic / FULL | 59 | 0.318 | 0.0018 | 1.44 | [1, 4, 19] | 0/3 | 3 |
| Ellipse periodic / FULL | 24 | 0.163 | 0.0050 | 0.74 | [5, 11.0, 19] | 0/0 | 0 |
| Line nonperiodic / SINGLE_NO_LOSS | 130 | 0.152 | 0.0009 | 0.69 | [1, 2.0, 6] | 0/7 | 6 |
| Ellipse periodic / SINGLE_NO_LOSS | 40 | 0.146 | 0.0018 | 0.67 | [4, 4.0, 6] | 0/1 | 1 |
| BSplineCurve degree=3 nonrational many-knots(>=9) nonperiodic / FULL | 46 | 0.137 | 0.0022 | 0.62 | [1, 1.0, 10] | 0/3 | 3 |
| Line nonperiodic / SPLIT_NO_LOSS | 34 | 0.102 | 0.0030 | 0.46 | [3, 4.0, 14] | 0/1 | 1 |
| BSplineCurve degree=4 nonrationalfew-knots(<9) nonperiodic / SPLIT_NO_LOSS | 16 | 0.084 | 0.0060 | 0.38 | [3, 7.5, 13] | 0/0 | 0 |
| Ellipse periodic / SPLIT_NO_LOSS | 16 | 0.051 | 0.0032 | 0.23 | [4, 6.5, 8] | 1/1 | 1 |
| BSplineCurve degree=4 nonrational many-knots(>=9) nonperiodic / SPLIT_NO_LOSS | 4 | 0.044 | 0.0110 | 0.20 | [10, 11.5, 12] | 0/0 | 0 |
| BSplineCurve degree=3 nonrationalfew-knots(<9) nonperiodic / SINGLE_NO_LOSS | 32 | 0.022 | 0.0006 | 0.10 | [1, 1.0, 3] | 0/1 | 1 |
| Line nonperiodic / FULL | 16 | 0.020 | 0.0013 | 0.09 | [1, 2.0, 3] | 0/0 | 0 |
| BSplineCurve degree=3 nonrationalfew-knots(<9) nonperiodic / SPLIT_NO_LOSS | 16 | 0.011 | 0.0006 | 0.05 | [2, 2.0, 2] | 0/0 | 0 |
| BSplineCurve degree=3 nonrationalfew-knots(<9) nonperiodic / PARTIAL | 4 | 0.010 | 0.0024 | 0.04 | [3, 4.0, 5] | 0/1 | 1 |

## top20

20 Cut, 7.753 s, 35.23% del costo totale. Le prime due famiglie coprono 35.23% del costo totale.

| Famiglia | N | Wall s | Mediana s | % costo totale | Candidati min/med/max | Fuzzy sensibili/sondati | Indizi tangenti |
|---|---:|---:|---:|---:|---|---:|---:|
| BSplineCurve degree=3 nonrational many-knots(>=9) nonperiodic / PARTIAL | 19 | 7.421 | 0.3892 | 33.72 | [2, 6, 22] | 19/19 | 19 |
| BSplineCurve degree=3 nonrational many-knots(>=9) nonperiodic / SPLIT_NO_LOSS | 1 | 0.331 | 0.3315 | 1.51 | [1, 1, 1] | 1/1 | 1 |

## top50

50 Cut, 14.262 s, 64.80% del costo totale. Le prime due famiglie coprono 64.14% del costo totale.

| Famiglia | N | Wall s | Mediana s | % costo totale | Candidati min/med/max | Fuzzy sensibili/sondati | Indizi tangenti |
|---|---:|---:|---:|---:|---|---:|---:|
| BSplineCurve degree=3 nonrational many-knots(>=9) nonperiodic / PARTIAL | 31 | 10.556 | 0.3419 | 47.96 | [1, 10, 22] | 31/31 | 31 |
| BSplineCurve degree=3 nonrational many-knots(>=9) nonperiodic / SPLIT_NO_LOSS | 18 | 3.561 | 0.1916 | 16.18 | [1, 2.0, 9] | 18/18 | 15 |
| BSplineCurve degree=3 nonrational many-knots(>=9) nonperiodic / SINGLE_NO_LOSS | 1 | 0.145 | 0.1453 | 0.66 | [6, 6, 6] | 0/1 | 1 |

## top100

100 Cut, 18.722 s, 85.07% del costo totale. Le prime due famiglie coprono 75.53% del costo totale.

| Famiglia | N | Wall s | Mediana s | % costo totale | Candidati min/med/max | Fuzzy sensibili/sondati | Indizi tangenti |
|---|---:|---:|---:|---:|---|---:|---:|
| BSplineCurve degree=3 nonrational many-knots(>=9) nonperiodic / PARTIAL | 44 | 11.788 | 0.2841 | 53.56 | [1, 6.0, 22] | 44/44 | 44 |
| BSplineCurve degree=3 nonrational many-knots(>=9) nonperiodic / SPLIT_NO_LOSS | 30 | 4.834 | 0.1426 | 21.96 | [1, 2.5, 9] | 28/30 | 27 |
| BSplineCurve degree=3 nonrational many-knots(>=9) nonperiodic / SINGLE_NO_LOSS | 24 | 1.974 | 0.0724 | 8.97 | [1, 2.0, 6] | 5/24 | 22 |
| BSplineCurve degree=3 nonrationalfew-knots(<9) nonperiodic / FULL | 2 | 0.126 | 0.0628 | 0.57 | [4, 4.0, 4] | 0/2 | 2 |

## top10percent

68 Cut, 16.367 s, 74.37% del costo totale. Le prime due famiglie coprono 71.57% del costo totale.

| Famiglia | N | Wall s | Mediana s | % costo totale | Candidati min/med/max | Fuzzy sensibili/sondati | Indizi tangenti |
|---|---:|---:|---:|---:|---|---:|---:|
| BSplineCurve degree=3 nonrational many-knots(>=9) nonperiodic / PARTIAL | 38 | 11.373 | 0.3004 | 51.68 | [1, 10.0, 22] | 38/38 | 38 |
| BSplineCurve degree=3 nonrational many-knots(>=9) nonperiodic / SPLIT_NO_LOSS | 25 | 4.378 | 0.1787 | 19.89 | [1, 2, 9] | 24/25 | 22 |
| BSplineCurve degree=3 nonrational many-knots(>=9) nonperiodic / SINGLE_NO_LOSS | 5 | 0.616 | 0.1205 | 2.80 | [3, 6, 6] | 0/5 | 5 |

## STOP / GO

RESULT: caratterizzazione di operandi reali, precedenza invariata, famiglie ordinate per costo.
MEASURED SPEEDUP: non applicabile; autopsia, non ottimizzazione.
CORRECTNESS: firma canonica della cattura conservata; 124 Cut sondati separatamente.
MEMORY: picco processo di cattura 263.5 MB, include operandi trattenuti per analisi.
COMPLEXITY: strumenti offline isolati dal prodotto.
DECISION: KEEP evidenze e REVISE prototipo mirato prima di qualsiasi bypass.
