# Prossima azione unica: adapter source-aware, Valvola 2 FRONT

Decisione architetturale ADOPT_RAW_HLR_ADAPTER. Prototipo isolato, produzione invariata e bypass OFF. Non iniziare un nuovo motore edge-face o un minimizzatore DistPC.

## HYPOTHESIS

Per una quota significativa della normalizzazione si possono usare ownership e intervalli nativi già calcolati da HLR, riservando Cut ai soli casi senza prova conservativa. La quota e il wall risparmiato devono essere misurati, non dedotti dai conteggi.

## IMPLEMENTATION / DATASET

Usare la FRONT della Valvola 2 congelata in validation/performance/hlr-architecture-2026-10-12/valve2-full e il native-context corrispondente di valve2-raw; raw ed emitted sono già verificati identici. Conservare frame, tolleranza 1e-6, categorie, precedenze e oracolo normalized. Estrarre dal solve esistente i parametri e le relazioni native senza eseguirne un secondo.

Costruire un mapping esplicito edge sorgente→edge HLR→carrier proiettato→intervalli e distinguere outline generati/ownership non risolta. Non equiparare carrier solo perché vicini su campioni o perché hanno un hash uguale. Le coincidenze non dimostrate, tolleranze endpoint indisponibili e frammentazioni ambigue seguono il percorso nativo Cut locale, mantenendo ordine e candidate set originali. Nessun fallback globale mascherato da coverage certificata.

## CORRECTNESS / MISMATCHES

Confrontare unioni geometriche in entrambe le direzioni per classe e visibilità, limiti parametrici, precedenza, orientamento, molteplicità richiesta e provenance. Spiegare ogni differenza di frammentazione rispetto all'oracolo. I witness puntuali e gli SVG restano diagnostici e non possono autorizzare un merge. Copertura certificata conta solo i casi con prova valida; gli altri rimangono fallback.

## WALL / CPU / MEMORY

Misurare A/B appaiato senza cattura, almeno tre run controllati sulla stessa vista. Separare costo del mapping, riconciliazione e fallback; riportare wall effettivamente risparmiato, CPU e memoria con limiti. Lo 0,331s del candidato congelato non è la baseline di un algoritmo equivalente.

## DECISION / EXIT

KEEP solo se non restano mismatch semantici non spiegati e il wall totale della vista migliora ripetibilmente, includendo mapping e fallback. REVISE se la correttezza è conservata ma il guadagno è assente/instabile; REJECT il meccanismo se richiede tolleranze più larghe, perdita di ownership o cambi di visibilità. Non fissare percentuali di risparmio non misurate.

Dopo questo gate, estendere lo stesso esperimento alle altre viste e alla Valvola 1 prima di qualsiasi integrazione. Eventuale integrazione futura richiede test, rollback, fallback delimitato, isolamento/cancellation preservati e nuovo benchmark server. Il target finale resta mediana cold exact <=5s su entrambe le valvole, oltre a tutti i gate funzionali: non è già raggiunto.
