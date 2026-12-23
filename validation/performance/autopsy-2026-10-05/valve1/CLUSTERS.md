# Autopsia Cut — Componente valvola 1

Dati diagnostici, non speedup end-to-end. Nessun bypass attivato. Famiglie principali disgiunte; composizione dei candidati e dettagli numerici disponibili nei JSON.

La sensibilità fuzzy significa variazione dei descrittori nelle prove a 0 e 2× il valore normale. Le tangenti quasi parallele sono indizi locali: non provano coincidenza su un intervallo. I casi non sondati restano sconosciuti.

## all

1467 Cut, 58.287 s, 100.00% del costo totale. Le prime due famiglie coprono 66.52% del costo totale.

| Famiglia | N | Wall s | Mediana s | % costo totale | Candidati min/med/max | Fuzzy sensibili/sondati | Indizi tangenti |
|---|---:|---:|---:|---:|---|---:|---:|
| BSplineCurve degree=3 nonrational many-knots(>=9) nonperiodic / PARTIAL | 123 | 28.927 | 0.1599 | 49.63 | [1, 4, 14] | 84/84 | 83 |
| BSplineCurve degree=3 nonrational many-knots(>=9) nonperiodic / SPLIT_NO_LOSS | 122 | 9.845 | 0.0216 | 16.89 | [1, 8.0, 14] | 35/37 | 34 |
| BSplineCurve degree=3 nonrationalfew-knots(<9) nonperiodic / SPLIT_NO_LOSS | 62 | 5.380 | 0.0791 | 9.23 | [2, 4.0, 12] | 25/25 | 25 |
| BSplineCurve degree=3 nonrational many-knots(>=9) nonperiodic / SINGLE_NO_LOSS | 225 | 4.103 | 0.0025 | 7.04 | [1, 2, 10] | 2/3 | 3 |
| BSplineCurve degree=8 nonrationalfew-knots(<9) nonperiodic / PARTIAL | 7 | 2.454 | 0.3372 | 4.21 | [9, 10, 11] | 7/7 | 7 |
| BSplineCurve degree=3 nonrationalfew-knots(<9) nonperiodic / SINGLE_NO_LOSS | 202 | 2.081 | 0.0009 | 3.57 | [1, 3.0, 12] | 0/3 | 1 |
| BSplineCurve degree=4 nonrationalfew-knots(<9) nonperiodic / SPLIT_NO_LOSS | 31 | 0.697 | 0.0153 | 1.20 | [2, 4, 13] | 1/1 | 0 |
| BSplineCurve degree=3 nonrationalfew-knots(<9) nonperiodic / PARTIAL | 23 | 0.667 | 0.0113 | 1.14 | [1, 5, 8] | 0/1 | 0 |
| BSplineCurve degree=8 nonrationalfew-knots(<9) nonperiodic / FULL | 9 | 0.608 | 0.0728 | 1.04 | [6, 8, 9] | 3/3 | 3 |
| BSplineCurve degree=3 nonrational many-knots(>=9) nonperiodic / FULL | 137 | 0.584 | 0.0022 | 1.00 | [1, 1, 10] | 0/0 | 0 |
| BSplineCurve degree=7 nonrationalfew-knots(<9) nonperiodic / SPLIT_NO_LOSS | 4 | 0.534 | 0.1336 | 0.92 | [9, 10.0, 11] | 3/3 | 3 |
| BSplineCurve degree=3 nonrationalfew-knots(<9) nonperiodic / FULL | 76 | 0.460 | 0.0016 | 0.79 | [1, 6.0, 14] | 0/2 | 0 |
| Circle periodic / PARTIAL | 8 | 0.368 | 0.0466 | 0.63 | [1, 1.0, 1] | 0/0 | 0 |
| Ellipse periodic / SPLIT_NO_LOSS | 42 | 0.322 | 0.0075 | 0.55 | [4, 9.0, 13] | 1/1 | 1 |
| BSplineCurve degree=5 nonrationalfew-knots(<9) nonperiodic / SPLIT_NO_LOSS | 6 | 0.283 | 0.0502 | 0.49 | [9, 50.0, 56] | 0/0 | 0 |
| BSplineCurve degree=4 nonrationalfew-knots(<9) nonperiodic / SINGLE_NO_LOSS | 43 | 0.211 | 0.0038 | 0.36 | [2, 5, 11] | 0/0 | 0 |
| Circle periodic / SINGLE_NO_LOSS | 25 | 0.136 | 0.0027 | 0.23 | [1, 3, 7] | 0/0 | 0 |
| Line nonperiodic / SPLIT_NO_LOSS | 79 | 0.116 | 0.0011 | 0.20 | [1, 1, 7] | 0/1 | 1 |
| Ellipse periodic / FULL | 38 | 0.114 | 0.0023 | 0.20 | [5, 9.0, 17] | 0/2 | 0 |
| Line nonperiodic / SINGLE_NO_LOSS | 123 | 0.088 | 0.0006 | 0.15 | [1, 1, 4] | 0/3 | 2 |
| BSplineCurve degree=8 nonrationalfew-knots(<9) nonperiodic / SPLIT_NO_LOSS | 4 | 0.081 | 0.0208 | 0.14 | [5, 8.5, 11] | 1/1 | 1 |
| Ellipse periodic / SINGLE_NO_LOSS | 40 | 0.078 | 0.0015 | 0.13 | [2, 4.5, 8] | 0/0 | 0 |
| Circle periodic / SPLIT_NO_LOSS | 19 | 0.069 | 0.0016 | 0.12 | [1, 2, 5] | 0/0 | 0 |
| BSplineCurve degree=1 nonrationalfew-knots(<9) nonperiodic / SINGLE_NO_LOSS | 4 | 0.033 | 0.0085 | 0.06 | [4, 4.5, 6] | 0/0 | 0 |
| BSplineCurve degree=4 nonrational many-knots(>=9) nonperiodic / SPLIT_NO_LOSS | 2 | 0.024 | 0.0120 | 0.04 | [9, 9.0, 9] | 0/0 | 0 |
| Line nonperiodic / FULL | 5 | 0.009 | 0.0017 | 0.02 | [1, 1, 3] | 1/1 | 0 |
| BSplineCurve degree=8 nonrationalfew-knots(<9) nonperiodic / SINGLE_NO_LOSS | 2 | 0.009 | 0.0046 | 0.02 | [1, 1.0, 1] | 0/0 | 0 |
| BSplineCurve degree=2 nonrationalfew-knots(<9) nonperiodic / SPLIT_NO_LOSS | 4 | 0.003 | 0.0008 | 0.01 | [4, 5.0, 6] | 0/0 | 0 |
| BSplineCurve degree=2 nonrationalfew-knots(<9) nonperiodic / SINGLE_NO_LOSS | 2 | 0.001 | 0.0004 | 0.00 | [2, 2.0, 2] | 0/0 | 0 |

## top20

20 Cut, 12.193 s, 20.92% del costo totale. Le prime due famiglie coprono 20.92% del costo totale.

| Famiglia | N | Wall s | Mediana s | % costo totale | Candidati min/med/max | Fuzzy sensibili/sondati | Indizi tangenti |
|---|---:|---:|---:|---:|---|---:|---:|
| BSplineCurve degree=3 nonrational many-knots(>=9) nonperiodic / PARTIAL | 18 | 10.829 | 0.6004 | 18.58 | [4, 4.0, 11] | 18/18 | 18 |
| BSplineCurve degree=3 nonrational many-knots(>=9) nonperiodic / SPLIT_NO_LOSS | 2 | 1.365 | 0.6823 | 2.34 | [3, 3.0, 3] | 2/2 | 2 |

## top50

50 Cut, 25.068 s, 43.01% del costo totale. Le prime due famiglie coprono 38.81% del costo totale.

| Famiglia | N | Wall s | Mediana s | % costo totale | Candidati min/med/max | Fuzzy sensibili/sondati | Indizi tangenti |
|---|---:|---:|---:|---:|---|---:|---:|
| BSplineCurve degree=3 nonrational many-knots(>=9) nonperiodic / PARTIAL | 39 | 20.001 | 0.5476 | 34.31 | [2, 6, 14] | 39/39 | 39 |
| BSplineCurve degree=3 nonrational many-knots(>=9) nonperiodic / SPLIT_NO_LOSS | 5 | 2.620 | 0.4727 | 4.50 | [1, 3, 10] | 5/5 | 5 |
| BSplineCurve degree=8 nonrationalfew-knots(<9) nonperiodic / PARTIAL | 4 | 1.685 | 0.4168 | 2.89 | [9, 10.0, 11] | 4/4 | 4 |
| BSplineCurve degree=3 nonrationalfew-knots(<9) nonperiodic / SPLIT_NO_LOSS | 2 | 0.763 | 0.3813 | 1.31 | [7, 7.0, 7] | 2/2 | 2 |

## top100

100 Cut, 35.844 s, 61.50% del costo totale. Le prime due famiglie coprono 52.69% del costo totale.

| Famiglia | N | Wall s | Mediana s | % costo totale | Candidati min/med/max | Fuzzy sensibili/sondati | Indizi tangenti |
|---|---:|---:|---:|---:|---|---:|---:|
| BSplineCurve degree=3 nonrational many-knots(>=9) nonperiodic / PARTIAL | 61 | 24.337 | 0.3877 | 41.75 | [1, 5, 14] | 61/61 | 61 |
| BSplineCurve degree=3 nonrational many-knots(>=9) nonperiodic / SPLIT_NO_LOSS | 21 | 6.375 | 0.2751 | 10.94 | [1, 4, 12] | 21/21 | 20 |
| BSplineCurve degree=8 nonrationalfew-knots(<9) nonperiodic / PARTIAL | 7 | 2.454 | 0.3372 | 4.21 | [9, 10, 11] | 7/7 | 7 |
| BSplineCurve degree=3 nonrationalfew-knots(<9) nonperiodic / SPLIT_NO_LOSS | 8 | 2.138 | 0.2609 | 3.67 | [6, 7.0, 11] | 8/8 | 8 |
| BSplineCurve degree=7 nonrationalfew-knots(<9) nonperiodic / SPLIT_NO_LOSS | 2 | 0.368 | 0.1842 | 0.63 | [9, 9.5, 10] | 2/2 | 2 |
| BSplineCurve degree=3 nonrational many-knots(>=9) nonperiodic / SINGLE_NO_LOSS | 1 | 0.171 | 0.1709 | 0.29 | [1, 1, 1] | 0/1 | 1 |

## top10percent

147 Cut, 41.691 s, 71.53% del costo totale. Le prime due famiglie coprono 59.11% del costo totale.

| Famiglia | N | Wall s | Mediana s | % costo totale | Candidati min/med/max | Fuzzy sensibili/sondati | Indizi tangenti |
|---|---:|---:|---:|---:|---|---:|---:|
| BSplineCurve degree=3 nonrational many-knots(>=9) nonperiodic / PARTIAL | 80 | 26.657 | 0.2966 | 45.73 | [1, 4.0, 14] | 80/80 | 79 |
| BSplineCurve degree=3 nonrational many-knots(>=9) nonperiodic / SPLIT_NO_LOSS | 33 | 7.798 | 0.2060 | 13.38 | [1, 4, 12] | 32/33 | 31 |
| BSplineCurve degree=3 nonrationalfew-knots(<9) nonperiodic / SPLIT_NO_LOSS | 22 | 4.033 | 0.1527 | 6.92 | [3, 7.5, 12] | 22/22 | 22 |
| BSplineCurve degree=8 nonrationalfew-knots(<9) nonperiodic / PARTIAL | 7 | 2.454 | 0.3372 | 4.21 | [9, 10, 11] | 7/7 | 7 |
| BSplineCurve degree=7 nonrationalfew-knots(<9) nonperiodic / SPLIT_NO_LOSS | 2 | 0.368 | 0.1842 | 0.63 | [9, 9.5, 10] | 2/2 | 2 |
| BSplineCurve degree=8 nonrationalfew-knots(<9) nonperiodic / FULL | 2 | 0.209 | 0.1045 | 0.36 | [6, 7.0, 8] | 2/2 | 2 |
| BSplineCurve degree=3 nonrational many-knots(>=9) nonperiodic / SINGLE_NO_LOSS | 1 | 0.171 | 0.1709 | 0.29 | [1, 1, 1] | 0/1 | 1 |

## STOP / GO

RESULT: caratterizzazione di operandi reali, precedenza invariata, famiglie ordinate per costo.
MEASURED SPEEDUP: non applicabile; autopsia, non ottimizzazione.
CORRECTNESS: firma canonica della cattura conservata; 178 Cut sondati separatamente.
MEMORY: picco processo di cattura 294.7 MB, include operandi trattenuti per analisi.
COMPLEXITY: strumenti offline isolati dal prodotto.
DECISION: KEEP evidenze e REVISE prototipo mirato prima di qualsiasi bypass.
