# Prestazioni misurate — 2 ottobre 2026

**Accettazione finale: NON superata.**

Misure seriali con il Python del pacchetto portabile. Sessione nuova per il primo calcolo, riusata per il secondo. Nessuna strumentazione del motore. Un campione per modello; avvio Python, HTTP, rendering, mesh e animazione box esclusi. Cache del sistema operativo non controllata. Non attribuire le differenze dai collaudi precedenti a nuove ottimizzazioni.

| Modello | Sei viste a freddo (s) | Riuso (s) | Sezione (s) | Regressione |
|---|---:|---:|---:|---|
| Cilindro+ | 0.144 | 0.003 | 0.137 | sì |
| Cubo+ | 0.059 | 0.002 | — | sì |
| Parallelepipedo+ | 0.070 | 0.001 | — | sì |
| Pezzo a L+ | 0.117 | 0.002 | — | sì |
| pezzo con piano inclinato+ | 0.197 | 0.002 | — | sì |
| Piastra con fori ciechi+ | 0.197 | 0.005 | 0.175 | sì |
| Scala+ | 0.173 | 0.002 | — | sì |
| Componente valvola 1 | 79.107 | 0.079 | 4.166 | sì |
| componente valvola 2 | 32.839 | 0.027 | 1.553 | sì |

Le sezioni sopra indicate riguardano soltanto le configurazioni del manifest. Le due valvole rispettano 5 s per queste sezioni e 0,1 s per il riuso, ma falliscono 5 s a freddo. Prima preview nelle sessioni già caricate: 0,572 e 0,291 s; ripetizione della medesima preview: 0,016 e 0,005 s. Non equivale alla latenza di una nuova orientazione.

La profilazione del 1 ottobre attribuisce il 99,765% e il 99,925% del tempo osservato alle funzioni strumentate. Le acquisizioni degli input/oracoli e le diagnostiche sono contabilizzate separatamente; tali profili servono a individuare i costi, non costituiscono benchmark puliti. HLR e Cut restano dominanti.

I risultati degli esperimenti sono in validation/performance/final-2026-10-01/valve2. General Fuse: risultato non equivalente; Bézier: nessuna riduzione delle 130 chiamate Cut della vista FRONT; pairwise: 428 chiamate native; copertura positiva: 189 prove native e 10 coperture, senza certificazione sufficiente. Nessun esperimento modifica la pipeline corrente.

Riproduzione: `runtime\python.exe -B tools\benchmark_portable.py`. Le firme di confronto del checkpoint precedente e i relativi sorgenti sono inclusi. Tutti i numeri dettagliati, CPU e SHA dei modelli sono in FINAL_BENCHMARKS.json.
