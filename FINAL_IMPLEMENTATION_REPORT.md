# Interventi e verifica — 2 ottobre 2026

## Modifiche integrate dopo il checkpoint del 29 settembre

- Launcher Windows con Python incluso, verifica iniziale, apertura automatica
  del browser ed errore esplicito se la porta è già occupata.
- Cartiglio modificabile: titolo, numero, studente, istituto, data e stato.
- Download SVG/PDF tramite file del motore identificati dal contenuto; un export
  successivo non modifica il file associato a un link precedente.
- Errori di esportazione riportati nell'interfaccia. Nessuna esportazione della
  preview come se fosse una tavola esatta.
- PDF con accenti italiani e limite Studente allineato ai 25 caratteri del cartiglio.
- Il pannello informativo laterale non copre più i controlli dell'esportazione
  nelle finestre strette.
- Pacchetto offline con runtime isolato, manifest SHA-256, sorgenti e strumenti
  per ripetere benchmark e analisi.

Le funzioni già presenti (riferimento didattico, sei viste, sessione persistente,
sezioni incrementali, tratteggio, annotazioni dei piani di taglio, unfolding)
sono conservate. Non è stato integrato un nuovo algoritmo esatto per le valvole.
Gli esperimenti in tools/experiment_* non sono importati dalla produzione.

## Verifiche

- 2 ottobre: 2174 test backend passati in 34,09 s, inclusi launcher, download immutabili e accenti PDF.
- 2 ottobre: 7 test frontend passati; TypeScript e build produzione riusciti.
  Rimane l'avviso del bundler per il modulo Three.js superiore a 500 kB.
- Runtime incluso: controllo iniziale riuscito; importazione, preview, sei viste,
  cartiglio e download verificati nel browser con Pezzo a L+.
- Browser: ricevuti realmente `Pezzo a L+.svg` e `Pezzo a L+.pdf`; i file
  contengono il cartiglio personalizzato. Evidenze in validation/performance/final-2026-10-01.
- Dataset: 9/9 firme delle sei viste identiche al checkpoint validato precedente.
  La firma comprende frame, curve, drafting, hatch, sezione e metriche; non è
  una prova universale per tutti i possibili STEP.
- Le sezioni del benchmark conservano le curve delle sei viste già calcolate.

Il namespace congelato e API v1 non sono stati modificati. Le modifiche locali
preesistenti sono conservate; nessun reset o commit automatico.

## Ricerca sulle prestazioni

La profilazione delle valvole attribuisce oltre il 99% del tempo strumentato.
HLR e sottrazioni booleane sono dominanti. Sono conservati input e oracoli esatti
per ogni vista. Il General Fuse globale provato non conserva la segmentazione;
la suddivisione Bézier e le sottrazioni a coppie non dimostrano il miglioramento
richiesto. Il test di copertura con EdgeEdge non ha la prova di tolleranza
necessaria per sostituire il percorso di produzione. Nessuno di questi tentativi
viene presentato come ottimizzazione conclusa o dimostrazione di impossibilità.
