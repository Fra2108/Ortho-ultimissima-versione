# Requisiti aperti — 2 ottobre 2026

1. **Prestazioni a freddo non accettate:** 79,107 s e 32,839 s sulle due valvole,
   contro il limite di 5 s. Il motore esatto mantiene HLR OCCT e Cut seriali.
2. La prima preview dopo il calcolo esatto richiede 572 e 291 ms sulle valvole;
   il riuso della stessa preview è rapido, ma non dimostra 200 ms su una nuova
   orientazione. Il tempo dell'importazione iniziale con mesh e dell'interazione
   completa nel browser non è incluso nel benchmark del motore.
3. IR unico, arrangement riutilizzato fra viste opposte, QI completo, kernel
   nativo specifico e pipeline parallela non sono stati implementati in produzione.
   Non sono stati esauriti tutti i redesign richiesti dal mandato operativo.
4. Un solo campione temporale seriale per modello nell'ultimo benchmark:
   nessuna stima p95 o promessa generale di prestazioni. Le cache del sistema
   operativo non sono azzerate. Le misure strumentate precedenti non sono
   direttamente confrontabili con questi tempi.
5. Il runtime isolato è collaudato sulla macchina corrente, non su una VM Windows
   pulita. L'inventario delle licenze transitive resta da completare prima della
   redistribuzione pubblica.
6. SVG/PDF sono rappresentazioni grafiche delle curve esatte con approssimazione
   del core; non sono file CAD analitici. Profilo OrthoLearn STANDARD_V1,
   senza attestazione generale ISO/UNI. Il PDF usa Helvetica con WinAnsi: supporta gli accenti italiani, ma
   sostituisce i caratteri non rappresentabili in Windows-1252; Unicode completo
   richiede lavoro.
7. Modalità docente esclusa come richiesto. Non si certifica la riproduzione
   integrale di tutti i dettagli di ogni tavola storica.

Questo è un candidato utilizzabile e verificabile, non il prodotto finale con
tutti i requisiti prestazionali soddisfatti.
