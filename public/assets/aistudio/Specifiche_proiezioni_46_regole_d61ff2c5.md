SPECIFICA TECNICA  /  REV. 1.0

Motore di proiezioni
ortogonali CAD

## Report di integrazione per l’AI sviluppatrice

46 regole attive • 5 casi di riferimento • criteri di collaudo e regressione

Obiettivo: migliorare completezza e fedeltà delle proiezioni ortogonali, riconoscimento delle feature, assi, primitive e rappresentazione convenzionale, mantenendo tutte le funzionalità già operative. Le specifiche sono indipendenti dal linguaggio e dal kernel effettivamente utilizzati.

Stato: specifica funzionale consolidata dalle discussioni e dai confronti grafici; da verificare sul codice e sui modelli STEP. Non è un attestato di conformità normativa o di avvenuta implementazione.

| Ambito | Indicazione |
| --- | --- |
| Identificativi | R001–R050, con quattro esclusioni; nessuna rinumerazione |
| Esclusioni | R012, R014, R015, R029: non implementare come nuove funzionalità |
| Fonti | Due tavole ideali in immagine; tre PDF di due fogli; schermate del sistema |
| Destinatario | AI incaricata dell’integrazione del motore esistente |

02 dicembre 2026

# 1. Mandato e vincoli di integrazione

L’AI deve partire dal progetto esistente: identificare il kernel e la pipeline attuale, salvaguardare il comportamento già corretto, aggiungere o correggere soltanto quanto necessario per soddisfare le regole attive. Non sostituire indiscriminatamente il motore né introdurre correzioni hard-coded per i cinque esempi. Ogni regola deve essere generalizzabile e tracciabile nel codice e nei test.

## Esclusioni tassative

| Regola esclusa | Vincolo operativo |
| --- | --- |
| R012 | Nessuna nuova scelta automatica o selettiva di visibilità dei nascosti; conservare i controlli esistenti. R025/R041/R042/R044 riguardano il calcolo corretto, non la scelta di mostrarli. |
| R014 | Non introdurre la proposta/generazione automatica dei piani di sezione. |
| R015 | Non introdurre la generazione automatica di tracce, frecce e lettere di sezione. R016 si applica solo alle sezioni già disponibili. |
| R029 | Non introdurre modifiche alla telecamera o alla visualizzazione 3D. R030/R031 riguardano il riferimento geometrico del componente e la coerenza delle viste. |

## Metodo e limiti delle fonti

Le tavole sono considerate il riferimento ideale su richiesta del committente. Nei tre PDF il foglio 1 mostra le sei proiezioni nel primo diedro, con linee nascoste; il foglio 2 contiene assonometrie e viste di dettaglio con soli spigoli visibili. Il confronto non costituisce una verifica di norme ISO/UNI. Le difformità sono osservazioni su immagini; le cause (HLR, tolleranze, classificazione, ricomposizione, rendering) sono ipotesi da verificare sui dati CAD. La presenza di uno spigolo sottile o molto ravvicinato può non essere risolvibile alla scala della schermata.

## Indice del report

2. Confronti per i cinque casi • 3. Regole complete • 4. Gerarchia e algoritmo • 5. Modello dati e tolleranze • 6. Collaudo e consegna • Appendice A: tavole e schermate.

# 2. Confronti con le tavole ideali

## A — Flangia con attacco quadrangolare e foro assiale

Riferimento: image(20261202-213323).png; sistema: image(20261202-214029).png. Il riferimento mostra due viste assiali, due longitudinali e sezione A-A. Il sistema riproduce i profili principali ma nella RIGHT non mostra la primitiva comune dei gruppi di fori; le croci dei piccoli fori sono cartesiane anziché radiali. In entrambe le viste assiali gli assi globali sono più lunghi del riferimento. Nelle longitudinali appaiono piccoli tratti aggiuntivi presso i raccordi della nervatura; verificare se siano spigoli tangenti reali, silhouette o artefatti. La tavola ideale omette i nascosti e contiene una sezione; il sistema mostra nascosti e quote, ma la scelta di omettere nascosti e la generazione di sezioni/tracce non sono richieste (R012/R014/R015 escluse). R013 riguarda soltanto la pertinenza degli assi secondari nel profilo già esistente. R016 riguarda il tratteggio di eventuali sezioni già supportate. 

Risultato richiesto e verifiche

Accettazione: primitiva comune nelle viste pertinenti, centro del foro e dei gruppi concentrici univoco, assi locali coerenti, fase del pattern ai centri, sporgenza contenuta; classificazione corretta dei tratti presso i raccordi. Quote e nomi opzionali, colore indipendente dalla geometria. Regole principali: R001–R011, R013, R016–R018, R019, R039, R050.

Evidenza visiva: consultare l’appendice A, caso A.

Anteprima delle proiezioni del sistema. Le immagini a pagina intera sono in appendice.

## B — Corpo con flange circolare e quadrangolare

Riferimento: media_1795638471157_b503d85d.jpg; sistema: cinque schermate image(20261202-214907), -214931, -214938, -214957, -215012. BOTTOM: primitiva già presente, ma assi cartesiani e radiali locali sovrapposti; nel riferimento due assi diagonali passano per le coppie contrapposte e il centro, mentre gli assi ortogonali sono più corti. TOP: i quattro fori agli angoli della flangia quadrangolare hanno croci locali, senza primitiva; questo comportamento già corretto deve essere preservato. I contorni concentrici esterni molto vicini appaiono come una sola linea nelle schermate: verificare se manca geometria o soltanto separazione grafica. RIGHT: fori posteriori visibili solo in parte; verificare gli intervalli di visibilità, mantenendo il centro reale. LEFT: attacco laterale, croci locali, cerchi concentrici e numerosi nascosti; l'asse verticale della tavola ideale coincide anche con la traccia di sezione, perciò non va confrontato come normale asse. FRONT: il riferimento centrale è in sezione, quindi non esiste confronto diretto completo. In RIGHT/LEFT/FRONT verificare i piccoli tratti neri presso nervature e raccordi senza eliminare dettagli reali. L'inclinazione delle schermate 3D non è un difetto richiesto da correggere (R029 esclusa).

Risultato richiesto e verifiche

Accettazione: BOTTOM con primitiva e due diametrali, senza croci ridondanti; TOP senza primitiva; assi centrali dimensionati per ambito, contorni distinti conservati, centri reali nelle occlusioni. Convergenza multipla controllata. Regole principali R019–R028, R035, R039, R047.

Evidenza visiva: consultare l’appendice A, caso B.

Anteprima del riferimento ideale. Le immagini a pagina intera sono in appendice.

## C — Componente 01: forcella

Fonte ideale: Componente_1_proiezioni.pdf, fogli 1–2. Ingombro STEP 137 × 50 × 60 mm; interasse geometrie cilindriche 100 mm, foro maggiore Ø36, fori estremi Ø12. Nel sistema (image(20261202-222853).png) l'orientamento è differente: RIGHT/LEFT mostrano occhielli longitudinali e TOP/BOTTOM la forcella verticale; nel PDF il prospetto è 137 × 60 e le viste assiali sono TOP/BOTTOM 137 × 50. Prima normalizzare il riferimento STEP. Contorno esterno dell'occhiello maggiore frammentato in archi neri; apertura longitudinale incompleta sul lato dell'occhiello; raccordo interno delle due branche interrotto da lacune tra rette e arco. Il PDF foglio 2 mostra chiaramente contorni completi e linee tangenti sottili. Foro principale con sede per linguetta: il sistema già riconosce il profilo modificato; preservare centro e geometria reale. Fori estremi delle due branche condividono potenzialmente l'asse: verificare nel CAD. FRONT/REAR attuali trasversali: confrontare a parità di orientamento, verificare raccordi, spigoli nascosti e sovrapposizioni. 

Risultato richiesto e verifiche

Accettazione: prospetto 137 × 60; laterali 50 × 60; pianta/dal basso 137 × 50. Contorno esterno e apertura interna completi, raccordo tra branche continuo, linee tangenti significative presenti, sede per linguetta distinta e asse corretto, fori estremi Ø12 e interasse 100. R030–R037, R041–R049.

Evidenza visiva: consultare l’appendice A, caso C.

Anteprima delle proiezioni del sistema. Le immagini a pagina intera sono in appendice.

## D — Componente 02: flangia trilobata a doppia parete

Fonte ideale: Componente_2_proiezioni.pdf, fogli 1–2. Ingombro STEP 75,5 × 20 × 80,95 mm; foro Ø50, tre assi di fori Ø10 su primitiva Ø75, posizioni a 120°. Nel sistema (image(20261202-223058).png) il lobo isolato è in alto, nel prospetto PDF è a destra e nel posteriore a sinistra. Ingombri in schermata circa 81 × 75,44, compatibili con rotazione e arrotondamento; le piccole differenze numeriche vanno verificate, non corrette a priori. FRONT/REAR senza primitiva, tre croci locali indipendenti. Il PDF mantiene croci locali insieme alla primitiva, dunque non imporre esclusivamente assi radiali. Il contorno trilobato appare generalmente completo. Confrontare transizioni e nascosti del foglio 1 con i soli visibili del foglio 2. Nelle viste di spessore sono presenti archi e aperture tra due pareti; verificare HLR con il riferimento corretto, perché la rotazione scambia le direzioni di osservazione. L'eventuale coassialità fra fori sulle due pareti deve essere verificata nel CAD prima del conteggio delle posizioni.

Risultato richiesto e verifiche

Accettazione: primitiva Ø75 presente anche dove esce dal contorno; tre posizioni a 120°, croci locali conformi al PDF, asse orizzontale comune dove coincidente; visibilità attraverso le aperture, nessun doppio conteggio. FRONT/REAR 75,5 × 80,95; laterali 20 × 80,95; TOP/BOTTOM 75,5 × 20. R019, R030/R031, R037–R042, R048–R050.

Evidenza visiva: consultare l’appendice A, caso D.

Anteprima delle proiezioni del sistema. Le immagini a pagina intera sono in appendice.

## E — Componente 03: disco con scarichi contrapposti

Fonte ideale: Componente_3_proiezioni.pdf, fogli 1–2. Ingombro 65 × 15 × 65 mm; foro centrale Ø16, quattro Ø7 su Ø44. Nel sistema (image(20261202-223151).png) gli scarichi del prospetto sono a sinistra/destra invece che in alto/basso: normalizzare riferimento. FRONT: contorno esterno interrotto presso gli scarichi in quattro punti mentre nel PDF rimane continuo; REAR: contorno esterno completo, archi interni con terminazioni da verificare. Primitiva Ø44 assente in entrambe le viste. Gli scarichi hanno raccordi e contorni paralleli nel PDF, in parte mancanti nelle schermate. Confrontare indipendentemente FRONT e REAR: le facce hanno geometria e visibilità differenti. Nelle viste di spessore TOP/BOTTOM/RIGHT/LEFT i nascosti sono frammentati e gli assi centrali spesso eccessivamente lunghi rispetto ai 15 mm. Verificare che siano lacune geometriche e non semplici pause del pattern. 

Risultato richiesto e verifiche

Accettazione: silhouette Ø65 continua quando il solido occupa l'intera impronta; primitiva Ø44, quattro fori Ø7, foro Ø16, scarichi e raccordi completi e distinti, visibilità diversa davanti/dietro, assi longitudinali proporzionati. FRONT/REAR 65 × 65; laterali 15 × 65; TOP/BOTTOM 65 × 15. R024, R032–R035, R038/R039, R041–R050.

Evidenza visiva: consultare l’appendice A, caso E.

Anteprima delle proiezioni del sistema. Le immagini a pagina intera sono in appendice.

# 3. Registro delle regole attive

Le regole sono requisiti di comportamento. I dettagli algoritmici sono proposte d’implementazione indipendenti dal kernel e possono essere sostituiti da metodi equivalenti, purché siano rispettati i risultati e i test. La numerazione originale è mantenuta. I requisiti più specifici prevalgono su quelli generali nei conflitti esplicitati al §4.

## Regole R001–R018

## R001 — Assi delle geometrie circolari

Generare un riferimento del centro per fori, perni, sedi e gruppi cilindrici visibili o pertinenti. Raggruppare le circonferenze concentriche e produrre una sola coppia di assi per gruppo, salvo la presenza di riferimenti polari equivalenti. Recuperare centro e direzione dalla geometria CAD; non dal bounding box dei tratti visibili.

Accettazione: Nessuna croce duplicata per foro con lamatura o più diametri; centro coincidente con quello geometrico. R019, R021, R039 stabiliscono le eccezioni polari.

## R002 — Riconoscimento delle circonferenze primitive

Per un gruppo di centri P_i e un centro candidato C, stimare il raggio R e verificare abs(norm(P_i−C)−R) ≤ eps_p per tutti i membri. Richiedere indizi di disposizione intenzionale (supporto, simmetria, assi paralleli, feature CAD se disponibile). Il diametro dei fori può differire. Generare una primitiva sottile a tratto lungo e corto; non equiparare automaticamente il gruppo grafico a una singola feature CAD.

Accettazione: Primitiva passante per i centri dei membri; niente primitive spurie per un pattern rettangolare (R019) o per tre punti arbitrari (R038).

## R003 — Assi radiali locali

Per ogni foro di un pattern polare riconosciuto, calcolare la direzione radiale unitaria (P_i−C)/R. In assenza di una rappresentazione condivisa o alternativa preferita, generare un asse locale che superi leggermente il contorno pertinente. La primitiva fornisce il riferimento trasversale. Riutilizzare gli assi globali coincidenti, senza duplicarli.

Accettazione: Centro leggibile; nessuna duplicazione. R020 consente assi diametrali, R039 consente croci locali per configurazioni come quella trilobata.

## R004 — Fase del tratto-punto

Posizionare il pattern affinché i punti geometrici significativi, in particolare i centri, coincidano con tratti effettivamente disegnati e non con lacune. Calcolare la fase dopo unificazione e clipping semantico. Conservare il centro riconoscibile anche con più assi concorrenti.

Accettazione: Due tratti non paralleli attraversano il centro, salvo convenzioni locali esplicite; R028 consente interruzioni sugli assi secondari.

## R005 — Primitive tra superfici differenti

Raggruppare i centri proiettati anche quando i fori appartengono a superfici, profondità e diametri differenti o sono parzialmente occlusi. Verificare che gli assi e la geometria di supporto rendano plausibile la disposizione. Due pattern con primitiva coincidente nella vista producono una sola entità grafica, mantenendo provenienze distinte.

Accettazione: Nel primo componente la vista RIGHT mostra la primitiva comune dei gruppi pertinenti; non fondere feature 3D distinte solo perché condividono il raggio.

## R006 — Orientamento degli assi locali

Per i fori isolati utilizzare assi ortogonali; per matrici rettangolari riferirsi alle direzioni della matrice; per pattern circolari utilizzare riferimenti polari o la soluzione adattiva R039. Riutilizzare un asse principale già presente quando coincide con il riferimento richiesto.

Accettazione: Assi coerenti con la disposizione e con il sistema locale; nessuna sovrapposizione inutile.

## R007 — Lunghezza funzionale degli assi

Determinare gli estremi dalle feature associate, non dal bounding box complessivo. Sulla retta d'asse usare s_min−delta e s_max+delta, con delta definito in unità grafiche e convertito alla scala della vista. Un asse di simmetria globale può estendersi oltre l'intero contorno se è realmente richiesto.

Accettazione: Assi poco sporgenti dal proprio ambito geometrico, senza estensione indiscriminata alla flangia esterna. Vedere R022 e R043.

## R008 — Unificazione degli assi collineari

Raggruppare le rette coincidenti entro tolleranze angolari e di distanza. Unire gli intervalli sovrapposti; collegare intervalli separati solo se esiste una relazione funzionale (ad es. fori coassiali su due branche). Conservare gli identificativi delle feature. Applicare il pattern dopo l'unione.

Accettazione: Nessun ispessimento da duplicazione, nessun collegamento artificiale tra assi indipendenti.

## R009 — Fase coordinata del tratteggio

Raccogliere i punti vincolanti: centri, intersezioni fra assi e fra asse radiale e primitiva. Parametrizzare la linea in lunghezza d'arco; sulla primitiva s=R·theta. Ottimizzare offset e, se necessario, moderate variazioni di passo e lunghezza dei tratti. Preservare il tipo grafico e la periodicità della curva chiusa.

Accettazione: Intersezioni leggibili su tratti effettivi; giunzione del pattern circolare non produce tratti anomali. R028 disciplina il centro multiplo.

## R010 — Filtraggio degli spigoli tangenti e artefatti

Classificare contorno apparente, spigolo vivo, transizione tangente, cucitura parametrica e bordo di tessellazione. Per normali unitarie coerenti valutare l'angolo acos(clamp(n1·n2,−1,1)) lungo lo spigolo, non in un solo punto. Eliminare cuciture prive di significato e artefatti, conservare silhouette e raccordi significativi secondo R035 e R047.

Accettazione: Scompaiono i tratti artificiali; rimangono tutti i raccordi reali richiesti. Vietato eliminare tutti gli spigoli G1 o tutti i segmenti corti.

## R011 — Priorità fra linee sovrapposte

Suddividere le curve agli estremi degli intervalli coincidenti e risolvere geometricamente la sovrapposizione. Per le categorie già previste: contorno/spigolo visibile > spigolo nascosto > traccia di sezione esistente > asse/primitiva > ausiliaria. Applicare solo a coincidenze lungo intervalli, non a semplici incroci. La traccia di sezione è citata solo se già supportata, senza introdurre R015. Per raccordi sottili usare una precedenza documentata che non nasconda contorni vivi; verificarla sul riferimento.

Accettazione: Una sola linea per intervallo coincidente; nessuno spigolo visibile degradato a nascosto. Conservare metadati delle entità soppresse.

## R013 — Assi secondari di geometrie nascoste

Distinguere asse principale, asse di feature visibile, di feature interamente nascosta e di feature rappresentata in sezione esistente. Nel profilo semplificato già disponibile, omettere se opportuno gli assi secondari isolati senza riferimento leggibile. Nei profili con nascosti mantenerli quando pertinenti. Non cambiare la politica di visualizzazione delle linee nascoste.

Accettazione: Nessun asse secondario orfano nel profilo semplificato; fori rappresentati in sezione mantengono gli assi pertinenti. R012 resta esclusa.

## R016 — Tratteggio delle sezioni già disponibili

Per una sezione richiesta mediante la funzionalità esistente, intersecare piano e solido, costruire regioni di materiale e cavità, applicare tratteggio uniforme per lo stesso componente solo alle regioni pertinenti. Gestire la convenzione per nervature sezionate longitudinalmente e trasversalmente; mantenere i contorni visibili oltre il piano secondo la sezione esistente.

Accettazione: Cavità e fori non tratteggiati; passo e orientamento coerenti. Nessuna generazione automatica di piani o tracce (R014/R015 escluse).

## R017 — Modalità diagnostica e tecnica

Separare classe semantica, visibilità e stile. Il profilo diagnostico può mantenere colori; quello tecnico usa linee monocromatiche distinguibili mediante tipo e spessore. Il cambio di stile non deve alterare coordinate, segmentazione, gruppi assiali o classificazione.

Accettazione: Stessa geometria nelle due modalità; leggibilità anche senza colore.

## R018 — Quotatura e nomi delle viste indipendenti

Trattare quote e denominazioni come livelli opzionali, indipendenti dal calcolo delle proiezioni. L'attivazione o disattivazione non deve modificare curve, assi e primitive. Non introdurre un nuovo algoritmo di quotatura completa.

Accettazione: Attivare/disattivare quote e nomi senza ricalcolare né modificare la geometria; nessuna regressione delle funzioni esistenti.

## Regole R019–R028

## R019 — Disposizione circolare o rettangolare

Valutare pattern circolari e cartesiani concorrenti. Quattro fori ai vertici di un rettangolo sono conciclici, quindi il fit circolare da solo è insufficiente. Usare contorno e simmetrie della flangia, direzioni dei lati, feature CAD esplicite se presenti, relazione con l'asse principale. Per flangia quadrangolare con fori agli angoli preferire croci locali; per flangia circolare o disposizione polare intenzionale preferire la primitiva. In caso ambiguo registrare la decisione e non inventare un pattern.

Accettazione: Secondo caso: BOTTOM con primitiva; TOP quadrangolare senza primitiva. Disco con scarichi: primitiva nonostante i quattro centri formino un quadrato. Prevale su R002/R005.

## R020 — Assi diametrali condivisi

Per due fori sulla stessa primitiva verificare norm((P_i−C)+(P_j−C)) ≤ eps_p. Se diametralmente opposti, preferire una retta comune passante per C quando migliora la leggibilità. Estenderla poco oltre i due contorni; riutilizzare eventuali assi principali coincidenti.

Accettazione: Vista BOTTOM del secondo caso: due assi diagonali condivisi; disco: assi orizzontale e verticale condivisi. R039 può scegliere alternative motivate.

## R021 — Soppressione dei riferimenti cartesiani ridondanti

Se primitiva e asse radiale/diametrale identificano già il centro del foro, rimuovere le croci cartesiane duplicate. Non creare assi aggiuntivi per lamature o svasature concentriche. Non applicare come divieto assoluto di croci nei pattern polari: R039 prevale per il trilobato.

Accettazione: Nessuna tripla rappresentazione locale nella disposizione polare a quattro fori; croci conservate dove previste dal riferimento.

## R022 — Ambito geometrico degli assi

Associare ogni asse a una funzione: foro, gruppo concentrico pertinente, coppia diametrale, simmetria locale o globale. Non includere automaticamente il diametro massimo di tutte le circonferenze concentriche. Calcolare l'intervallo in base all'ambito selezionato.

Accettazione: Secondo caso: assi centrali TOP limitati al foro pertinente; BOTTOM assi ortogonali più contenuti rispetto alle diagonali dei fori periferici.

## R023 — Pattern distinti delle linee

Usare linea continua per contorni visibili; tratteggio a segmenti per spigoli nascosti; tratto lungo/corto per assi e primitive; continua sottile per raccordi tangenti significativi. Definire passo e spessore in unità grafiche della tavola, senza confondere stile con geometria. Coordinare fase e scala con R004/R009.

Accettazione: Nessuna confusione fra linea nascosta e asse in monocromia; pattern leggibile a scale differenti.

## R024 — Spigoli distinti e ravvicinati

Separare coincidenza geometrica reale, errore numerico e distanza fisica piccola. Per circonferenze concentriche confrontare abs(R1−R2) con una tolleranza geometrica compatibile con la B-Rep. Conservare entrambi i contorni se distinti e da rappresentare; non usare distanza in pixel per eliminarli.

Accettazione: Doppio contorno della flangia e dei raccordi conservato se confermato dal modello; zoom non cambia il numero di entità geometriche.

## R025 — Visibilità parziale degli spigoli

Per ogni curva parametrica gamma(t), t in [a,b], calcolare gli intervalli visibili e nascosti separatamente. Determinare i punti di cambio visibilità con precisione coerente con la geometria, anche per archi, ellissi e spline. Gestire le coincidenze tramite R011.

Accettazione: Foro parzialmente coperto da flangia: porzione esposta continua e porzione occlusa classificata correttamente, non intera curva visibile/nascosta.

## R026 — Centri di geometrie parzialmente occluse

Recuperare centro, raggio e asse dalla curva/superficie CAD originaria anche se è visibile un solo arco. Non usare il centro del bounding box dell'arco. Generare i riferimenti pertinenti se la feature è riconoscibile; R013 governa quelle interamente nascoste.

Accettazione: Centro del foro invariato al variare dell'occlusione; nessuna croce spostata.

## R027 — Linee di nervature e raccordi

Classificare contorni di nervature, spigoli vivi, transizioni tangenti, cuciture e artefatti mediante topologia e geometria 3D. Rappresentare visibili/nascosti secondo classificazione; conservare transizioni significative sottili secondo R035. Non eliminare segmenti solo per la loro lunghezza.

Accettazione: I tratti isolati del fusto del secondo caso vengono verificati; i raccordi reali restano, gli artefatti scompaiono.

## R028 — Intersezioni multiple degli assi

Quando più di due direzioni convergono, garantire almeno due tratti non paralleli effettivamente disegnati al centro. Regolare la fase degli assi secondari; è ammessa una breve lacuna locale al centro per ridurre addensamento, senza perdere la direzione né i riferimenti ai fori periferici.

Accettazione: Nel BOTTOM del secondo caso il centro resta riconoscibile pur con quattro direzioni. Eccezione esplicita a R004/R009 per il centro multiplo.

## Regole R030–R050

## R030 — Riferimento geometrico del componente

Definire l'orientamento prima della proiezione: assi STEP per riprodurre i PDF, riferimento selezionato dall'utente, oppure modalità automatica già prevista. Non forzare l'orientamento di un singolo esempio su tutti i solidi. Conservare e registrare il riferimento utilizzato. È distinto da R029, che resta esclusa.

Accettazione: Forcella con prospetto 137×60 mm; trilobato 75,5×80,95 mm; disco con scarichi orientati come il PDF quando si usano i riferimenti STEP.

## R031 — Propagazione dell'orientamento

Applicare la stessa trasformazione rigida a tutte le direzioni di osservazione e ai riferimenti locali delle sei viste. Per una rotazione Q, trasformare coerentemente l'intera terna. Mantenere allineamenti, scala comune e convenzione di disposizione selezionata. Non ruotare indipendentemente una vista per adattarla a un'immagine.

Accettazione: Nel primo diedro: BOTTOM sopra FRONT, TOP sotto, RIGHT a sinistra, LEFT a destra; lobo isolato a destra nel prospetto del trilobato e a sinistra nel posteriore.

## R032 — Conservazione della silhouette

Calcolare il limite della regione occupata dalla proiezione del solido S, cioè boundary(proj_d(S)), oltre ai contorni interni pertinenti. Includere spigoli e contorni apparenti generati dalle superfici, anche senza edge B-Rep esplicito. Per superfici regolari le curve candidate soddisfano n(P)·d=0; verificarne visibilità, degenerazioni, bordi e adiacenza. Non confondere il contorno dell'impronta con tutti i contorni interni visibili.

Accettazione: Occhiello della forcella e bordo esterno del disco continui ove il modello lo impone; nessun vuoto artificiale, nessuna chiusura di uno scarico realmente passante.

## R033 — Chiusura delle aperture

Costruire un grafo di curve proiettate per contorno: estremi, adiacenze, provenienza e intervalli di visibilità. Verificare la chiusura delle aperture completamente visibili; ammettere contorni aperti per cave comunicanti con l'esterno o parti occluse. Recuperare ogni tratto mancante dalla geometria reale, mai aggiungere un segmento arbitrario.

Accettazione: Apertura longitudinale della forcella completa e raccordata; aperture realmente aperte e occluse restano tali.

## R034 — Ricomposizione delle curve frammentate

Per curve consecutive verificare norm(gamma1(b1)−gamma2(a2)) ≤ eps_p; se è attesa tangenzialità, confrontare tangenti orientate secondo la percorrenza con acos(clamp(t1·t2,−1,1)) ≤ eps_theta. Richiedere coerenza di provenienza, classe, supporto e adiacenza; preservare cambi di direzione reali. Riunire gli intervalli validi, non colmare buchi non verificati.

Accettazione: Raccordo interno della forcella senza lacune artificiali; nessun raccordo inventato tra feature vicine ma distinte.

## R035 — Raccordi tangenti significativi

Introdurre una classe separata per limiti tangenti che descrivono raccordi reali. Rappresentarli con linea continua sottile quando visibili nel profilo di riferimento; classificare quelli nascosti secondo il profilo esistente. Escludere cuciture e artefatti, conservare contorni apparenti con la classe prioritaria. La continuità G1 da sola non è motivo di soppressione.

Accettazione: Linee parallele ai bordi e all'apertura della forcella, raccordi degli scarichi del disco, coerenti con i PDF. Prevale sulle interpretazioni soppressive di R010/R027.

## R036 — Geometrie cilindriche interrotte

Identificare superfici cilindriche anche se tagliate da linguette, cave, scarichi o fori intersecanti. Raggruppare facce parziali compatibili per asse, raggio e supporto geometrico; non ricostruire una circonferenza fisica completa se manca materiale. Conservare l'asse della superficie cilindrica originaria.

Accettazione: Foro Ø36 della forcella con sede per linguetta: profilo reale non circolare, asse cilindrico corretto e stabile in viste opposte.

## R037 — Coassialità tra feature fisicamente separate

Per rette L1=P1+t d1 e L2=P2+s d2, con direzioni unitarie, verificare norm(d1×d2) ≤ sin(eps_theta) e norm((P2−P1)×d1) ≤ eps_p. Considerare anche antiparallelismo. Conservare feature distinte e creare gruppo assiale quando geometricamente e funzionalmente pertinente; permettere un asse comune attraverso lo spazio vuoto.

Accettazione: Fori nelle due branche della forcella o pareti del trilobato condividono riferimenti senza duplicazione; non fondere i fori fisici in una sola feature.

## R038 — Pattern circolari di cardinalità arbitraria

Non limitare N ai numeri pari o a 4/6/8. Per pattern regolare theta_i=theta0+2*pi*i/N, verificare residui angolari, raggio, centro significativo, assi paralleli e geometria di supporto; non fissare theta0. Supportare gruppi non uniformi quando vi sono indizi sufficienti di appartenenza a una stessa primitiva. Tre centri non allineati definiscono sempre un cerchio: richiedere evidenza indipendente. Due soli centri richiedono un centro/raggio di riferimento già giustificato.

Accettazione: Trilobato: 3 posizioni a 120° sulla Ø75; disco: 4 sulla Ø44. Nessun pattern polare spurio per tre centri arbitrari.

## R039 — Scelta adattiva degli assi polari

Valutare asse globale, coppie diametrali, radiali locali e croci cartesiane locali. Minimizzare ridondanza mantenendo riconoscibilità. Per il trilobato di riferimento usare croci locali con primitiva, riutilizzando assi coincidenti; per quattro fori cardinali usare assi globali e primitiva, per quattro diagonali usare diametrali se opportuno. Non scegliere esclusivamente in base a N; seguire geometria e profilo.

Accettazione: Riproduzione dei tre schemi di riferimento senza imporre raggi lunghi al trilobato. Prevale su R003/R006/R021 in caso di conflitto.

## R040 — Conteggio di posizioni assiali distinte

Dopo R037, contare le posizioni distinte del pattern nella vista e non il numero delle facce cilindriche o dei fori fisici. Conservare separatamente cardinalità fisica e cardinalità grafica. Raggruppare solo assi verificati, non semplici proiezioni coincidenti senza controllo 3D.

Accettazione: Trilobato: sei fori fisici ipotizzati su due pareti coassiali corrispondono a tre posizioni, una primitiva; il conteggio fisico deve essere verificato sul CAD.

## R041 — Visibilità attraverso aperture e cavità

Per ogni punto candidato P, verificare se il raggio P+t d, t>0, diretto all'osservatore, incontra materiale prima dell'osservatore. Escludere l'autointersezione numerica presso P mediante tolleranza controllata. Usare HLR basato sulla B-Rep o metodo equivalente; calcolare i cambi di visibilità lungo le curve, non solo il centro di feature. Bounding box e profondità media non bastano.

Accettazione: Geometrie interne visibili nello spazio fra pareti del trilobato e attraverso fori passanti; porzioni effettivamente occluse nascoste.

## R042 — Visibilità delle viste opposte

Per direzioni d e −d ricalcolare indipendentemente HLR, contorni apparenti, spigoli e raccordi, usando riferimenti 2D coerenti. Non specchiare semplicemente le linee visibili del prospetto. Proiettare le stesse feature 3D per assi e primitive.

Accettazione: Disco: differenti contorni degli scarichi e delle facce davanti/dietro, primitiva comune correttamente proiettata; forcella: sede per linguetta nella posizione corretta.

## R043 — Lunghezza degli assi longitudinali

In vista longitudinale di una feature cilindrica, calcolare l'intervallo dalla proiezione della profondità assiale effettiva, non dal diametro. L_asse=L_p+2 delta quando l'estensione è simmetrica; delta è sporgenza grafica controllata. Per gruppi coassiali separati includere il vuoto pertinente secondo R037.

Accettazione: Disco spessore 15 mm: assi longitudinali solo leggermente sporgenti; forcella: asse comune attraversa entrambe le branche quando pertinente.

## R044 — Continuità geometrica delle linee nascoste

Mantenere la curva geometrica continua a prescindere dal pattern tratteggiato. Coordinare la fase lungo lunghezza curvilinea tra intervalli contigui compatibili; separare quando cambia visibilità o classe. Non confondere le lacune di rendering con lacune geometriche; non aggiungere tratti mancanti senza recupero dal CAD.

Accettazione: Linee nascoste dei tre componenti complete e coerenti con il PDF foglio 1; nessuna modifica automatica alla loro attivazione (R012 esclusa).

## R045 — Tolleranze separate

Gestire separatamente eps_p (punti), eps_theta (angoli), eps_c (coincidenze curve), eps_v (visibilità), eps_t (topologia), eps_a (approssimazione curve), eps_g (grafica). Le prime dipendono da unità e precisione del modello, l'ultima da scala e risoluzione. Documentare unità, valori, origine e motivazione; non usare un epsilon universale. Evitare fusioni transitive che superano la tolleranza del gruppo.

Accettazione: Due curve distanti 0,3 mm restano distinte quando geometricamente reali, anche a scale ridotte; la sola risoluzione non elimina entità.

## R046 — Conservazione delle curve analitiche

Preservare linee, archi, circonferenze, ellissi e spline quando il kernel lo consente. Una circonferenza proiettata può diventare circonferenza, ellisse o segmento; un segmento può degenerare in punto. Distinguere curva di calcolo da tessellazione grafica. Se l'approssimazione è inevitabile, imporre un errore controllato e registrarlo.

Accettazione: Curve regolari e stabili rispetto allo zoom; misure, intersezioni e assi basati su geometria analitica o approssimazione verificata. Regola preventiva: nessuna prova di poligonalizzazione macroscopica nelle schermate.

## R047 — Priorità della silhouette sul filtraggio tangente

Prima identificare contorni apparenti e visibilità, poi classificare raccordi e spigoli, infine filtrare solo ciò che è ridondante. Nessun tratto tangente che appartiene al contorno apparente può essere eliminato per la sola tangenzialità.

Accettazione: Silhouette e raccordi di chiusura della forcella e del disco rimangono completi. Prevale su R010, R027 e R035 quando una curva ha funzione di silhouette.

## R048 — Verifica incrociata delle viste

Nel riferimento dei PDF con FRONT lungo Y, confrontare larghezza×altezza: FRONT/REAR Lx×Lz, RIGHT/LEFT Ly×Lz, TOP/BOTTOM Lx×Ly. Usare solo geometria fisica per gli ingombri, senza assi, quote o etichette. Verificare corrispondenza di centri, interassi, livelli e spessori mediante trasformazioni note fra viste.

Accettazione: Ingombri nominali dei tre PDF rispettati entro tolleranza documentata; allineamenti tra viste e corrispondenza dei centri verificati numericamente.

## R049 — Provenienza e classificazione persistenti

Ogni porzione proiettata mantiene identificatori della feature, edge se esiste, facce sorgenti, tipo di curva, intervallo parametrico, geometria 2D, visibilità, stato di coincidenza, categoria semantica e stile. La silhouette può derivare da facce senza edge esplicito. Non distruggere provenienza quando si divide, unifica o sopprime graficamente una curva.

Accettazione: Una feature con più intervalli di visibilità conserva un centro e un riferimento originario; diagnostica permette di risalire al CAD.

## R050 — Primitive indipendenti dal materiale

Generare primitive e assi come riferimenti ausiliari, fuori dall'HLR degli spigoli fisici. Permettere che attraversino vuoti, aperture, regioni esterne al contorno locale e superfici diverse. La primitiva è completa geometricamente; applicare solo le soppressioni grafiche locali previste da R011 e il pattern R009.

Accettazione: Trilobato: primitiva Ø75 continua come entità, anche fuori dal profilo trilobato; asse coassiale continua attraverso il vuoto.

# 4. Gerarchia e algoritmo operativo

## 4.1 Risoluzione esplicita dei conflitti

| Regole coinvolte | Decisione di integrazione |
| --- | --- |
| R002/R005 vs R019/R038 | Non ogni insieme conciclico è polare. Prima valutare contesto 3D, simmetria, supporto e centro significativo; poi generare la primitiva. |
| R003/R006/R021 vs R020/R039 | Scegliere riferimenti adattivi: assi globali o diametrali se pertinenti; croci locali con primitiva nel caso trilobato; radiali locali negli altri casi idonei. |
| R004/R009 vs R028 | Ai centri ordinari garantire intersezione effettiva; al centro multiplo due direzioni non parallele bastano, con eventuali lacune secondarie. |
| R007/R008 vs R022/R037/R043 | Unire e dimensionare per ambito funzionale. Attraversare vuoti solo per gruppi assiali correlati, non per allineamento accidentale. |
| R010/R027 vs R032/R035/R047 | La silhouette e le aperture effettive prevalgono sul filtro tangente. Raccordi reali significativi sottili; artefatti e cuciture senza significato eliminati. |
| R011/R024/R045 | Coincidenza verificata in unità geometriche; vicinanza grafica non basta. Risolvere sovrapposizioni solo sugli intervalli coincidenti. |
| R013/R044/R050 | HLR calcola i nascosti fisici, non occlude i riferimenti ausiliari. La scelta di mostrare i nascosti resta quella esistente. |
| R016 vs R014/R015 escluse | Tratteggiare soltanto sezioni già richieste/supportate, senza creare nuove procedure di scelta o annotazione. |

# 4.2 Pipeline raccomandata

## 0. Inventario e baseline

Mappare import STEP, kernel, unità, HLR, proiezioni, classificazione, assi, stili, export. Conservare output e test dei cinque casi prima di modificare.

## 1. Riferimento

R030/R031: scegliere terna coerente, direzioni e disposizione. Salvare trasformazione e scala; non toccare la telecamera.

## 2. Analisi B-Rep

R036/R037/R045/R046/R049: riconoscere facce cilindriche, coniche, raccordi, topologia, assi, gruppi; preservare geometrie e identificativi.

## 3. Proiezione e HLR

R025/R032/R041/R042: proiettare edge, silhouette da facce, individuare intervalli visibili/nascosti per ogni direzione.

## 4. Contorni e priorità

R010/R011/R024/R027/R033–R035/R044/R047: ricomporre, controllare chiusure, conservare distinti, classificare raccordi, risolvere coincidenze.

## 5. Pattern di fori

R002/R005/R019/R038/R040: ricavare centri da feature, deduplicare posizioni assiali, riconoscere pattern e risolvere ambiguità.

## 6. Riferimenti ausiliari

R001/R003/R006–R008/R013/R020–R022/R026/R039/R043/R050: creare assi, primitive, unificare e calcolare ambito, senza HLR fisico.

## 7. Stile

R004/R009/R017/R023/R028: calcolare fase, tipo, spessore e profili. R011 risolve anche coincidenze con gli ausiliari. Applicare stile a valle.

## 8. Verifica e moduli

R016/R018/R048: verificare ingombri, coerenza, quote/nomi opzionali, sezioni esistenti. Esportare report diagnostico e risultati di regressione.

# 4.3 Pseudocodice di riferimento

La seguente sequenza è indicativa; non implica che questi nomi di funzioni siano presenti nel progetto.

```
model = import_existing_step_or_cad()
ref = resolve_reference(model, user_reference, existing_mode)
tol = derive_tolerances(model.units, kernel_precision, scale)
features = analyze_brep(model, tol)
axial_groups = group_verified_coaxial_features(features, tol)
for view in orthogonal_views(ref):
    candidates = project_edges_and_face_silhouettes(model, view)
    intervals = compute_HLR(candidates, model, view, tol)
    contours = rebuild_verified_contours(intervals, tol)
    validate_projected_footprint_and_openings(contours, model, view)
    physical = classify_and_filter(contours, preserve_silhouette=True)
    positions = projected_distinct_axial_positions(axial_groups, view)
    patterns = recognize_supported_patterns(positions, features, tol)
    refs = build_adaptive_centerlines_and_PCD(patterns, features, view)
    refs = merge_and_size_by_functional_scope(refs, tol)
    all_curves = resolve_interval_coincidences(physical, refs, tol)
    styles = assign_styles_and_optimize_dash_phase(all_curves, scale)
    render_using_existing_visibility_settings(styles)
validate_cross_view_dimensions_and_alignment()
run_regression_tests_and_report()
```

Non interpolare una curva mancante soltanto per chiudere un contorno; se il recupero dal CAD non riesce, emettere un errore diagnostico. Non ricavare i centri da tratti visibili frammentati. Non usare la geometria di un modello ideale come sostituto della geometria di input.

# 5. Modello dati e diagnostica

## 5.1 Struttura minima consigliata

| Entità / campi | Contenuto |
| --- | --- |
| Model / View | Unità, riferimento STEP, trasformazione, direzione osservatore, base 2D, scala, schema di disposizione, identificativo vista. |
| Feature | ID, facce sorgenti, tipo, asse 3D, centro/raggio se pertinente, profondità, gruppo assiale, geometria di supporto, grado di certezza del riconoscimento. |
| ProjectedCurve | ID, sourceEdgeId opzionale, sourceFaceIds, featureId o lista di provenienze, tipo curva, geometria 2D, intervallo parametrico e lunghezza d’arco, visibilità, coincidenza, categoria semantica. |
| ReferenceEntity | ID, tipo (asse/PCD/croce), gruppo, centro, raggio, direzione, ambito, intervallo, punti vincolanti, regole applicate. |
| Style | Profilo, classe linea, colore, spessore, pattern lungo/corto, passo, fase, soppressioni locali, unità grafiche. |
| Diagnostics | Regola applicata, feature/curve coinvolte, residui, tolleranza, motivazione, esito (OK/FAIL/DA VERIFICARE), eventuale fallback. |

## 5.2 Tolleranze e unità

Separare tolleranze lineari in mm o unità modello, angolari in radianti e grafiche in mm sulla tavola (o pixel convertiti solo per il rendering). Definire eps_p, eps_theta, eps_c, eps_v, eps_t, eps_a, eps_g secondo R045. Non sono stati stabiliti valori numerici universali: ricavarli dalle precisioni del kernel e dal modello, documentare i valori usati e verificare modelli a scale differenti. La sporgenza delta degli assi è un parametro grafico da calibrare, non una distanza fissa arbitraria nel modello.

## 5.3 Diagnostica obbligatoria di sviluppo

Per ogni vista registrare conteggi per classe, contorni non chiusi inattesi, intervalli di visibilità, gruppi assiali, primitive candidate accettate/rifiutate con motivazione, curve eliminate e provenienza. Rendere distinguibile un errore di proiezione da un problema di stile. I nomi dei campi sono proposti, non vincolanti.

# 6. Collaudo e consegna

## 6.1 Sequenza delle priorità

| Priorità | Intervento e verifiche |
| --- | --- |
| P0 – critica | R032, R033, R034, R047: silhouette, aperture, ricomposizione e precedenze; R041: visibilità attraverso vuoti. |
| P1 – alta | R030/R031/R048: normalizzare orientamento prima dei confronti; R035/R024/R045: raccordi, contorni distinti e tolleranze; R038/R039/R019: primitive e assi adattivi. |
| P2 – completamento | R037/R040/R043/R050: assi e gruppi separati; R004/R009/R023/R028: pattern e leggibilità; altre regole attive da integrare senza regressioni. |

La normalizzazione dell’orientamento è un prerequisito dei test di confronto, anche se la correzione della silhouette ha priorità funzionale maggiore.

## 6.2 Protocollo di test

Usare i modelli CAD originali corrispondenti alle tavole. Congelare prima dell’intervento le schermate, le configurazioni e gli output vettoriali se disponibili. Confrontare viste geometricamente equivalenti, stessa scala e stesso profilo; verificare separatamente il foglio 1 con nascosti e il foglio 2 con soli visibili. Non imporre una politica automatica di attivazione dei nascosti. Verificare numericamente ingombri, interassi, diametri, posizioni assiali, lunghezze e continuità. Il confronto grafico deve tenere conto della differenza di spessore, risoluzione e tratteggio.

## 6.3 Criteri di rilascio

Ogni regola R001–R050 attiva deve avere esito OK, FAIL oppure DA VERIFICARE motivato, con riferimenti ai test. Un FAIL su silhouette, apertura o visibilità reale impedisce di considerare il motore conforme al riferimento. Non dichiarare superato un test non eseguito. Preservare le funzionalità pregresse e documentare eventuali incompatibilità con il kernel.

# 6.4 Matrice dei test di regressione

| ID | Input e controllo | Esito atteso |
| --- | --- | --- |
| T01 | Caso A: flange differenti, fori concentrici e misti | Primitiva comune quando verificata; nessun asse duplicato; R001–R009, R039. |
| T02 | Caso B: BOTTOM con fori diagonali | Primitiva, diametrali condivisi, niente croci ridondanti; R020/R021/R028. |
| T03 | Caso B: TOP con fori agli angoli | Croci locali, nessuna primitiva spuria; R019. |
| T04 | Caso B: foro parzialmente occluso | Centro corretto, arco visibile e intervalli nascosti coerenti; R025/R026. |
| T05 | Forcella: silhouette, apertura e raccordi | Nessuna lacuna ingiustificata; raccordi sottili presenti; R032–R035/R047. |
| T06 | Forcella: linguetta e fori estremi | Asse originale, profilo reale, coassialità verificata; R036/R037. |
| T07 | Trilobato: pattern dispari e pareti | Ø75, tre posizioni a 120°, croci, primitiva esterna al materiale; R038–R041/R050. |
| T08 | Disco: scarichi e facce opposte | Ø65, Ø44, quattro Ø7, raccordi e HLR indipendente; R032/R035/R042. |
| T09 | Disco: asse longitudinale | Sporgenza moderata oltre spessore 15; R043. |
| T10 | Tutti: orientamento e dimensioni | Corrispondenza STEP e allineamenti, R030/R031/R048. |
| T11 | Zoom/scala e stili | Geometria invariata; curve distinte e pattern leggibile; R017/R023/R024/R045/R046. |
| T12 | Nascosti e coincidenze | Continuità geometrica e precedenza, senza cambiare controlli; R011/R044. |

# 6.5 Test sintetici aggiuntivi e output richiesto

| ID | Caso limite | Esito atteso |
| --- | --- | --- |
| T13 | Tre fori non allineati senza centro/supporto significativo | Nessuna primitiva automatica basata sul solo fit; R038. |
| T14 | Due fori coassiali su pareti separate; due fori solo apparentemente coincidenti | Un gruppo solo per coassialità verificata, non per coincidenza 2D; R037/R040. |
| T15 | Due spigoli molto vicini ma distinti; due realmente coincidenti | Conservare i primi, unificare i secondi; R011/R024/R045. |
| T16 | Apertura realmente aperta; apertura interamente visibile e chiusa | Non inventare chiusure; recuperare contorno completo ove reale; R033. |
| T17 | Profilo sezione esistente con foro e nervatura | Tratteggio solo materiale pertinente; nessuna nuova scelta automatica di piano/traccia; R016. |
| T18 | Quote, etichette, stile diagnostico | Commutazione senza modifica geometrica; R017/R018. |
| T19 | Asse concorrente multiplo e primitiva chiusa | Intersezioni significative, fase coordinata e nessun addensamento eccessivo; R004/R009/R028. |
| T20 | Segmento corto vero e segmento spurio | Conservare il reale, eliminare l’artefatto con motivazione; R010/R027/R035. |

## Consegna richiesta all’AI sviluppatrice

Fornire una versione integrata del progetto con modifiche tracciabili, una tabella regola → modulo/funzione → test → esito, l’elenco dei parametri e tolleranze adottati, le tavole rigenerate dei cinque casi quando i relativi CAD sono disponibili, i confronti prima/dopo e i limiti residui. Se il CAD originale non è disponibile, non ricostruirlo arbitrariamente da screenshot per dichiarare i test superati. Non modificare i file di riferimento.

Formato consigliato del log: ID regola | vista | ID feature/curva | operazione | residuo/tolleranza | risultato | motivazione.

# A.1  /  Caso A – tavola ideale

Riferimento originale: image(20261202-213323).png.

Riferimento visivo: image(20261202-213323).png

# A.2  /  Caso A – sistema

Proiezioni generate: image(20261202-214029).png. Confrontare primitive, assi e raccordi.

Riferimento visivo: image(20261202-214029).png

# A.3  /  Caso B – tavola ideale

Riferimento originale: media_1795638471157_b503d85d.jpg.

Riferimento visivo: media_1795638471157_b503d85d.jpg

# A.4  /  Caso B – sistema

RIGHT e FRONT: controllare occlusioni, nervature e raccordi. FRONT non è una sezione.

Riferimento visivo: image(20261202-214907).png

Riferimento visivo: image(20261202-214931).png

# A.5  /  Caso B – sistema

TOP e LEFT: disposizioni rettangolari, centri locali, geometrie concentriche.

Riferimento visivo: image(20261202-214938).png

Riferimento visivo: image(20261202-214957).png

# A.6  /  Caso B – sistema

BOTTOM: assi diametrali, croci ridondanti e primitiva.

Riferimento visivo: image(20261202-215012).png

# A.7  /  Caso C – PDF foglio 1

Componente_1_proiezioni.pdf, pagina 1. Proiezioni ortogonali nel primo diedro.

Riferimento visivo: pdf1_p1.png

# A.8  /  Caso C – PDF foglio 2

Componente_1_proiezioni.pdf, pagina 2. Assonometrie e dettagli con soli spigoli visibili.

Riferimento visivo: pdf1_p2.png

# A.9  /  Caso C – sistema

Schermata originale image(20261202-222853).png. Confrontare a parità di riferimento geometrico.

Riferimento visivo: image(20261202-222853).png

# A.10  /  Caso D – PDF foglio 1

Componente_2_proiezioni.pdf, pagina 1. Proiezioni ortogonali nel primo diedro.

Riferimento visivo: pdf2_p1.png

# A.11  /  Caso D – PDF foglio 2

Componente_2_proiezioni.pdf, pagina 2. Assonometrie e dettagli con soli spigoli visibili.

Riferimento visivo: pdf2_p2.png

# A.12  /  Caso D – sistema

Schermata originale image(20261202-223058).png. Confrontare a parità di riferimento geometrico.

Riferimento visivo: image(20261202-223058).png

# A.13  /  Caso E – PDF foglio 1

Componente_3_proiezioni.pdf, pagina 1. Proiezioni ortogonali nel primo diedro.

Riferimento visivo: pdf3_p1.png

# A.14  /  Caso E – PDF foglio 2

Componente_3_proiezioni.pdf, pagina 2. Assonometrie e dettagli con soli spigoli visibili.

Riferimento visivo: pdf3_p2.png

# A.15  /  Caso E – sistema

Schermata originale image(20261202-223151).png. Confrontare a parità di riferimento geometrico.

Riferimento visivo: image(20261202-223151).png
