# OrthoLearn — aggiornamento didattico e sessioni CAD

## Ambito

Working copy autoritativa: `C:\Users\sager\Documents\Codex\2026-09-08\files-mentioned-by-the-user-read\work\OrthoLearn`.
Il WIP precedente è preservato. Nessun reset, restore, commit automatico, modifica ACL o configurazione Git globale.
Le directory congelate `orthocore`, Public API v1 e orientation v1 non vengono modificate.

## Implementazione

- Un processo CAD persistente per modello attivo, massimo due processi. Ogni processo serializza le proprie richieste; nessun handle OCCT viene condiviso tra processi.
- STEP identificato dal contenuto SHA-256, B-Rep persistente e analisi assiale/simmetria una volta per sessione.
- Cache limitate per riferimenti, mesh, viste esatte, anteprime e sezioni. Chiavi con l'intero ViewFrame, senza arrotondamenti. Annullare un lavoro in corso termina il suo processo e invalida quella sessione; il lavoro successivo ricostruisce il modello.
- `execute(..., session=ModelSession())` permette riuso esplicito. Senza sessione esplicita l'API diretta resta stateless.
- Orientamento manuale da faccia piana o da XY/XZ/YZ STEP. Rotazioni del riferimento locale di ±90° intorno a X/Y/Z, calcolate nel backend.
- Poly HLR OCCT separato per l'anteprima FRONT. Non alimenta né la tavola né l'export. Conferma esplicita per Exact HLR.
- Sezioni calcolate dopo le viste ordinarie: il modello di sessione riusa le sei viste e costruisce la sola sezione. La sezione conserva `source_view`, può essere aggiunta o sostituire la vista nella tavola. La geometria ordinaria resta disponibile.
- Visibilità delle linee nascoste per vista, controlli griglia/assi/piani/oggetto, proiezione FRONT visibile accanto al modello, cartiglio con studente/istituto/data e adattamento del foglio allo spazio disponibile.
- Projection Cube, unfolding, mesh CAD sezionata, SVG/PDF, center marks, pitch circles e provenance conservati.
- Prima regola FAST_SAME_ELLIPSE molto conservativa, ancora shadow-only: tutti i Cut OCCT restano eseguiti. Le tolleranze sono lette dagli edge effettivamente passati al Boolean. Un contatore distingue concordanze e divergenze rispetto all'oracle.

## Validazione già eseguita

- Baseline iniziale: 2143 passati, un errore dovuto ai metadati mancanti dell'installazione Python. Installazione editable del progetto ripristinata nella sua `.venv`, senza modificare le dipendenze.
- Regressione completa dopo gli interventi sul motore: 2166 test passati.
- Frontend: sei test passati, controllo TypeScript e build produzione riusciti.
- Confronto sui nove STEP: output esatto coincidente con il working tree conservato prima degli interventi, incluse curve, classificazioni, riferimenti, drafting, tratteggi e metriche.
- Il backup di sorgenti/frontend/test prima degli interventi è in `validation/performance/session-2026-09-27/before-changes.zip`.

## Prestazioni misurate

Misura diretta API delle sei viste, senza mesh, animazione, tavola o trasporto HTTP. Dati completi e firme degli output in `validation/performance/session-2026-09-27/benchmark.json`.

| Modello | Prima, primo calcolo | Dopo, primo calcolo | Dopo, riuso | Sezione incrementale |
|---|---:|---:|---:|---:|
| Componente valvola 1 | 117,410 s | 127,340 s | 0,090 s | 7,175 s |
| componente valvola 2 | 50,840 s | 49,636 s | 0,048 s | 2,507 s |

I sette modelli più semplici richiedono circa 0,063–0,260 s al primo calcolo dopo la modifica e 0,002–0,005 s al riuso. Nel riuso non viene eseguito alcun Cut.

Questa coppia di misure non dimostra un'accelerazione del primo calcolo: sulla valvola 1 il wall è peggiorato, mentre la CPU è sostanzialmente invariata (105,656 contro 105,453 s). Sulla valvola 2 il wall è simile. La cache migliora il riuso e il lavoro incrementale; non risolve il costo iniziale dei Boolean.

## Limiti espliciti

- Il target 2–5 secondi per il primo calcolo esatto delle valvole NON è raggiunto.
- Non viene dichiarato raggiunto un massimo teorico delle prestazioni.
- FAST_SAME_ELLIPSE non è un bypass di produzione. Casi periodici, inversioni, prossimità alle tolleranze e famiglie non supportate conservano il fallback.
- La cache è di sessione, non su disco; non sopravvive al riavvio o all'annullamento del processo CAD.
- Il profilo grafico resta OrthoLearn STANDARD_V1; nessuna nuova dichiarazione generale di conformità ISO/UNI.

## Chiusura verifiche del 29 settembre 2026

- Suite completa: **2168 passed in 73.01s**; frontend **6/6**, TypeScript e build finale riusciti. Rimane l'avviso dimensionale del modulo Three.js (527 kB non compressi).
- Browser desktop: importazione del Pezzo a L+, conferma delle viste esatte, cubo completamente aperto, tavola e pannello di esportazione verificati. La build finale è stata ricaricata e il cubo ricontrollato dopo l'ottimizzazione del rendering a scena ferma.
- Browser 1024×768: modello e proiezione FRONT, comandi del riferimento e sezione leggibili. Screenshot `validation/performance/session-2026-09-27/tablet-2026-09-29.png`. Non equivale a una certificazione su ogni dispositivo touch.
- La verifica precedente della sostituzione TOP con A-A ha riscontrato etichetta A-A, assenza di TOP e presenza del tratteggio nell'SVG. I due test aggiunti coprono sostituzione della vista e nascosti indipendenti.
- SVG/PDF sono coperti dai test del motore. L'osservazione automatica del download nel browser integrato è scaduta: il salvataggio del file tramite quel browser non è dichiarato verificato.

### Esperimento scartato: cache dei singoli Boolean

`tools/audit_boolean_reuse.py` è solo diagnostico e ha eseguito comunque tutti i Cut. Confronta la serializzazione binaria degli input e degli output; non modifica la produzione.

| Modello | Cut | Input ripetuti identici | Costo delle chiavi | Tempo dei Cut ripetuti |
|---|---:|---:|---:|---:|
| Valvola 1 | 1467 | 15 | 7,959 s | 0,077 s |
| Valvola 2 | 672 | 2 | 6,480 s | 0,011 s |

Tutti i risultati ripetuti erano identici, ma il costo delle chiavi supera largamente il risparmio potenziale: la cache dei Boolean non è stata introdotta. Questo esperimento strumentato, svolto durante altre verifiche, non sostituisce il benchmark accoppiato prima/dopo.

Il classificatore shadow ha usato il fallback su tutti i Cut delle due valvole: 2127 casi BSpline e 12 non supportati. La regola per ellissi non accelera questi modelli. Dati in `validation/performance/session-2026-09-27/boolean-reuse-audit.json`.
