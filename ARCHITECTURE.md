# OrthoLearn - Architecture v4.3

## Cronologia delle revisioni
- **v4.3 - 2026-09-05** - Public Orientation v1: assistenza planare esplicita, analisi assiale deterministica, facade portabili e integrazione end-to-end con la Public API v1 congelata.
- **v3.0 - 2026-09-03** - Formalizzate congiuntamente Phase 17 e Phase 18. Phase 17 introduce export SVG/PDF deterministico esclusivamente da RenderSheet2D. Phase 18 introduce sezioni complete esatte mediante piano di sezione, half-space clipping e intersezione CAD esatta, senza alterare la topologia sorgente.
- **v2.8 - 2026-09-03** - Formalizzata Phase 16 come unico livello di discretizzazione controllata delle curve vettoriali esatte. La tolleranza lineare e definita in millimetri di foglio e convertita nelle unita della curva mediante unit_scale_mm. La discretizzazione e backend-neutral, preserva identita e classificazione HLR e produce polilinee finite consumabili dai futuri exporter senza ricalcolo geometrico.
- **v2.7 - 2026-09-02** - Formalizzata Phase 15 come rappresentazione vettoriale esatta e backend-neutral della tavola styled. Le TopoDS_Edge HLR vengono enumerate per ciascuna categoria senza tessellazione e mantengono il proprio dominio parametrico. La conversione dalle coordinate View2D alle coordinate metriche di foglio resta una valutazione parametrica interpretativa; nessuna trasformazione B-Rep viene applicata. Formalizzata inoltre la roadmap conclusiva del progetto fino alla Phase 20.
- **v2.6 - 2026-09-02** - Formalizzata Phase 14 come livello grafico vettoriale pre-rendering. Le otto categorie HLR della View2D vengono associate a stili di linea metrici mediante una DrawingStylePolicy esplicita. Le TopoDS_Shape HLR restano esatte e invariate; line width e dash pattern sono metadata in millimetri di foglio e non vengono scalati con DrawingScale. Non vengono introdotti polilinee, tessellazione, SVG, PDF, canvas o raster.
- **v2.5 - 2026-09-02** - Formalizzata Phase 13 come layout metrico della tavola. Introdotti bounds 2D delle View2D, conversione esplicita model-unit-to-mm, drawing scale uniforme, foglio e margini metrici, gap minimo e anchor metrici delle viste. Il posizionamento preserva gli allineamenti first-angle usando come riferimento la origine locale (0,0) di ogni View2D. La geometria View2D non viene trasformata; le trasformazioni di foglio restano metadata separato. Rendering, styling, title block, dimensioning e formato grafico restano fuori scope.
- **v2.4 - 2026-09-02** - Formalizzata Phase 12 come layout logico delle sei viste ortografiche secondo il metodo del primo angolo. FRONT resta il riferimento centrale; TOP e posizionata sotto, BOTTOM sopra, LEFT a destra e RIGHT a sinistra. La vista REAR puo essere collocata sul lato destro o sinistro, come ammesso dal metodo first-angle, mediante una scelta esplicita RearPlacement. La Phase 12 introduce esclusivamente slot logici discreti e non coordinate di pagina, spacing metrico, drawing scale, clipping, styling o rendering.
- **v2.3 - 2026-09-02** - Formalizzata Phase 11 View2D come primo livello di composizione per singola vista. View2D associa il WireframeProjection esatto-parametrico della Phase 9 agli otto gruppi exact-HLR 2D della Phase 10 senza produrre nuova geometria, senza trasformazioni post-HLR e mantenendo Phase 9 e Phase 10 come rami indipendenti da TopoDS_Shape + ViewFrame. Layout in primo angolo, drawing scale, styling, tessellazione e rendering restano fuori dalla Phase 11.
- **v2.2 - 2026-09-02** - Corretto il contratto introdotto in v2.1 dopo verifica diretta della pipeline exact HLR. HLRAlgo_Projector.Project() standalone non costituisce l'oracle delle coordinate finali HLR. La geometria estratta dalla pipeline HLRBRep_Algo + HLRBRep_HLRToShape con In3d=False e gia espressa nelle coordinate 2D canoniche coerenti con la Phase 8, anche con ViewFrame.origin non nullo. Rimosso quindi ogni requisito di post-HLR rebasing o traslazione correttiva.
- **v2.1 - 2026-09-02** - Corretto il contratto di coordinate dello exact HLR: HLRAlgo_Projector e HLRBRep_HLRToShape producono coordinate 2D raw orientate secondo ViewFrame.right/up ma non automaticamente ribasate su ViewFrame.origin. Introdotto il canonical HLR 2D rebasing x_view=x_raw-(O dot right), y_view=y_raw-(O dot up), necessario per la conformita numerica con la Phase 8.
- **v2.0 - 2026-09-02** - Formalizzata la Phase 10 exact Hidden Line Removal come ramo indipendente da WireframeProjection, basato su HLRBRep_Algo e HLRAlgo_Projector ortografico derivato dal ViewFrame; separati i risultati sharp, smooth G1, sewn CN e outline nelle componenti visible/hidden, senza isoparametriche, tessellazione, layout o rendering.
- **v1.9 - 2026-09-01** - Formalizzata la CAD wireframe projection parametrica: identita topologica OCCT IsSame, Location cumulative applicate esattamente una volta, dominio parametrico sorgente preservato, gestione esplicita degli edge degeneri e delle curve 3D mancanti, separazione da tessellazione, visibilita, HLR, layout e rendering; aggiornata la roadmap con rinumerazione delle fasi successive.
- **v1.8 - 2026-09-01** - Formalizzata la proiezione matematica elementare di punti: spazio cartesiano ambiente comune, ViewCoordinates, ViewPoint2D, coordinate x_view/y_view/view_depth, base di vista ortonormale sinistrorsa, proiezione ortografica, invarianza rispetto a moti rigidi globali, scaling uniforme, conservazione delle unita e separazione da topologia CAD, visibilita, layout e rendering.
- **v1.7 - 2026-09-01** - Formalizzata la semantica di ViewFrame, la convenzione di segno della vista FRONT, view_normal come quantita derivata, le sei viste canoniche, le coordinate cartesiane geometriche della vista, view_depth e la separazione rigorosa da rendering, layout first-angle e riconoscimento geometrico della Phase 6.
- **v1.6 - 2026-09-01** - Formalizzata la costruzione di una retta geometrica rappresentativa per un gruppo di evidenze coassiali mediante consenso geometrico pesato per area, tensore di orientamento invariante rispetto al verso dei candidati, consenso della posizione mediante punti di minima distanza dall'origine, canonicalizzazione esclusivamente computazionale del verso numerico e validazione finale contro tutte le evidenze.
- **v1.5 - 2026-09-01** - Formalizzato il ranking geometrico dei gruppi assiali mediante area relativa delle superfici assiali di supporto; definiti `axial_support_area`, `axial_support_total_area`, `axial_support_fraction`, ranking levels con level anchor, tolleranza dimensionless versionata e separazione rigorosa tra ranking, confidence, selezione dell'asse principale e costruzione del TeachingFrame.
- **v1.4 - 2026-09-01** - Formalizzato il completamento canonico computazionale degli orientamenti assiali sottodeterminati per simmetria; definiti uso limitato della base computazionale associata al `ModelFrame`, selezione numericamente stabile del riferimento canonico, provenienza del completamento e divieto di completare quando `axis_sense` e `UNRESOLVED`.
- **v1.3 - 2026-09-01** - Formalizzati `AngularAlignment` e `ReferenceSense`; separati esplicitamente asse vincolato e senso del riferimento geometrico; definita la semantica non circolare del senso rispetto al vettore sorgente; imposto il completamento della terna mediante ortonormalita e destrorsita; vietata la risoluzione implicita di `UNRESOLVED` mediante il verso fornito dal kernel geometrico.
- **v1.2 - 2026-09-01** - Formalizzato l'orientamento mediante asse geometrico: ruolo interno `axis_alignment`, mapping didattico dell'interfaccia, proiezione canonica del riferimento angolare, rappresentazione esplicita della sottodeterminazione per simmetria e divieto di dedurre implicitamente il segno dell'asse dal verso fornito dal kernel geometrico.
- **v1.1 - 2026-09-01** - Formalizzata la costruzione canonica del TeachingFrame mediante 
ront_normal e up_reference; separata esplicitamente la normale geometrica frontale dalla futura 
iew_direction, la cui relazione con il TeachingFrame sarà definita nella Phase 7.
- **v1.0** - Architettura iniziale approvata.

## 1. Scopo del progetto

OrthoLearn è un sistema software didattico destinato alla generazione, visualizzazione e comprensione delle proiezioni ortografiche di modelli CAD tridimensionali.

Il sistema deve permettere di:

- importare modelli CAD 3D;
- definire correttamente l'orientamento didattico del modello;
- individuare la vista principale;
- generare automaticamente le sei viste ortografiche;
- utilizzare il metodo del primo angolo, o metodo europeo;
- distinguere linee visibili, nascoste e di contorno;
- generare viste in sezione;
- mantenere, quando tecnicamente possibile, la relazione tra geometria 3D e geometria 2D proiettata;
- mostrare didatticamente come una vista 2D deriva dal modello tridimensionale;
- visualizzare il modello all'interno del parallelepipedo o cubo delle proiezioni;
- mostrare assi e piani coordinat come strumenti di orientamento;
- animare l'apertura dei piani di proiezione;
- produrre rappresentazioni vettoriali utilizzabili per disegno tecnico;
- funzionare inizialmente come applicazione locale;
- poter diventare successivamente un'applicazione accessibile via browser da PC e tablet;
- poter essere utilizzato contemporaneamente da più studenti senza richiedere loro l'installazione di FreeCAD, Python o OpenCascade.

La prima versione operativa non richiede un server remoto.

---

# 2. Principio architetturale fondamentale

Il motore geometrico deve essere completamente indipendente:

- dall'interfaccia grafica;
- dal browser;
- dal server;
- dall'animazione;
- dai formati di esportazione;
- dal sistema operativo del client.

Il core deve poter essere eseguito autonomamente tramite Python.

Il passaggio futuro:

applicazione locale\
→ applicazione web locale\
→ server remoto\
→ accesso da PC e tablet

non deve richiedere una riscrittura del motore geometrico.

Il software deve essere progettato per separare:

1. geometria CAD;
2. orientamento;
3. proiezione;
4. rappresentazione 2D;
5. layout;
6. esportazione;
7. visualizzazione 3D;
8. animazione;
9. interfaccia utente;
10. infrastruttura client/server.

---

# 3. Kernel geometrico

Il kernel geometrico principale sarà:

OpenCascade Technology — OCCT

utilizzato da Python tramite binding OCP.

FreeCAD non sarà una dipendenza runtime del prodotto finale.

FreeCAD potrà essere utilizzato durante lo sviluppo esclusivamente come:

- riferimento;
- strumento di confronto;
- ambiente indipendente per validare risultati;
- generatore di tavole di controllo tramite TechDraw.

Il core di OrthoLearn non deve dipendere dall'interfaccia, dai documenti o dagli oggetti specifici di FreeCAD.

---

# 4. Versione Python e aggiornabilità dell'ambiente

Python costituisce una componente interna dell'ambiente di esecuzione e non fa parte dell'interfaccia pubblica utilizzata dagli utenti client.

La versione Python utilizzata dal backend non deve essere visibile né rilevante per lo studente.

Il sistema non deve esporre ai client dipendenze dalla specifica versione Python utilizzata.

La versione Python utilizzata da ciascuna release stabile di OrthoLearn deve essere:

- esplicitamente definita;
- riproducibile;
- testata;
- associata a precise versioni delle dipendenze.

Le dipendenze Python e native, incluse OCP e OpenCascade, devono essere versionate.

Un aggiornamento della versione Python non viene effettuato automaticamente quando viene pubblicata una nuova versione dell'interprete.

Ogni aggiornamento deve essere trattato come una migrazione controllata.

La procedura di aggiornamento deve prevedere:

1. creazione di un nuovo ambiente isolato;
2. installazione delle dipendenze compatibili;
3. esecuzione dell'intera suite di test;
4. esecuzione della suite geometrica di regressione;
5. confronto dei risultati con la release stabile precedente;
6. verifica delle operazioni STEP;
7. verifica dell'HLR;
8. verifica delle sei proiezioni;
9. verifica delle sezioni;
10. verifica degli exporter;
11. verifica del mapping 3D → 2D;
12. promozione della nuova versione Python soltanto dopo il superamento dei test.

La versione stabile precedente deve poter continuare a essere utilizzata fino alla validazione completa della nuova configurazione.

Il codice del core non deve dipendere intenzionalmente da comportamenti non documentati di una specifica versione Python.

Gli ambienti virtuali non costituiscono parte permanente del progetto.

L'ambiente deve poter essere ricreato a partire da:

- codice sorgente;
- `pyproject.toml`;
- file di lock delle dipendenze;
- configurazione del progetto;
- suite di test.

---

# 5. Formato CAD principale

Il formato geometrico autorevole sarà:

STEP / STP

I modelli STEP devono mantenere, quando disponibile, la rappresentazione B-Rep originale.

Formati mesh quali:

- STL;
- OBJ;

potranno essere aggiunti successivamente.

Essi non devono però modificare o indebolire il comportamento del motore destinato alla geometria B-Rep.

Il sistema deve distinguere chiaramente tra:

- pipeline B-Rep;
- eventuale pipeline mesh.

Le due pipeline potranno condividere strutture dati superiori come `View2D`, ma non devono essere confuse a livello geometrico.

---

# 6. Geometria originale e ModelFrame

Ogni modello CAD possiede un sistema di riferimento originale.

Questo sistema viene denominato:

`ModelFrame`

Il `ModelFrame` rappresenta:

- coordinate originali del file STEP;
- posizione originale;
- orientamento originale;
- eventuali assi geometrici originari.

Non deve essere assunto che gli assi XYZ originali del modello abbiano significato didattico.

Un modello può essere stato salvato:

- ruotato;
- inclinato;
- traslato;
- con assi non coerenti con la vista principale desiderata.

Il `ModelFrame` non determina automaticamente:

- FRONT;
- REAR;
- LEFT;
- RIGHT;
- TOP;
- BOTTOM.

La geometria originale non deve essere modificata permanentemente per definire le viste.

---

# 7. TeachingFrame

OrthoLearn deve introdurre un secondo sistema di riferimento indipendente denominato:

`TeachingFrame`

Il `TeachingFrame` rappresenta il riferimento didattico scelto per l'esercizio.

Concettualmente:

ModelFrame\
→ OrientationTransform\
→ TeachingFrame

Il `TeachingFrame` deve contenere almeno:

- origine;
- asse X;
- asse Y;
- asse Z.

Gli assi devono formare un sistema ortonormale destrorso.

## 7.1 Costruzione canonica del TeachingFrame

La Phase 5 deve costruire l'orientamento del `TeachingFrame` a partire da due riferimenti geometrici:

- `front_normal`: normale geometrica frontale non nulla;
- `up_reference`: riferimento verticale non nullo e non parallelo a `front_normal`.

La convenzione canonica è:

```text
Z_T = normalize(front_normal)

Y_T = normalize(
    up_reference
    - (up_reference · Z_T) Z_T
)

X_T = normalize(Y_T × Z_T)
```

Da cui:

```text
X_T × Y_T = Z_T
```

`Z_T` rappresenta esclusivamente la normale geometrica frontale del riferimento didattico.

`Y_T` è ottenuto proiettando `up_reference` sul piano ortogonale a `Z_T` e normalizzando il risultato.

`X_T` completa la terna ortonormale destrorsa.

Se `front_normal` è nullo, oppure se la proiezione di `up_reference` sul piano ortogonale a `Z_T` è nulla entro la tolleranza geometrica adottata, i riferimenti non sono sufficienti a costruire il `TeachingFrame`.

In tale caso il sistema deve richiedere un riferimento geometrico valido invece di introdurre una direzione arbitraria.

Questa convenzione definisce esclusivamente il riferimento geometrico didattico.

Il termine `front_normal` non indica una direzione di osservazione e non deve essere interpretato come `view_direction`.

La Phase 5 non definisce la direzione di osservazione della futura vista FRONT.

La relazione tra il `TeachingFrame` e la futura `view_direction` deve essere stabilita esplicitamente nella Phase 7 mediante il `ViewFrame`, inclusa la scelta del segno rispetto a `Z_T`.

La stessa costruzione canonica deve essere utilizzata indipendentemente da come siano stati ottenuti `front_normal` e `up_reference`, inclusi:

- selezione di una faccia planare;
- asse geometrico con riferimento angolare;
- piani o riferimenti geometrici didattici;
- ulteriori strumenti di orientamento introdotti in futuro.

Gli strumenti di orientamento non devono introdurre convenzioni alternative per costruire gli assi del `TeachingFrame`.

# 8. Determinazione della vista principale

Il sistema non deve assumere che la vista principale sia determinabile automaticamente.

La vista principale contiene anche una scelta:

- progettuale;
- funzionale;
- convenzionale;
- didattica.

OrthoLearn può suggerire orientamenti probabili, ma non deve sostituire automaticamente la scelta dell'utente o del docente, salvo modalità esplicitamente configurate.

La definizione dell'orientamento principale deve poter avvenire attraverso diversi strumenti.

Tutti gli strumenti devono produrre come risultato finale lo stesso oggetto logico:

`TeachingFrame`

Il motore di proiezione non deve sapere come il `TeachingFrame` sia stato determinato.

---

# 9. Orientamento libero del modello

L'interfaccia deve permettere inizialmente allo studente di ruotare liberamente il modello.

Questo consente di:

- riconoscere il pezzo;
- confrontarlo con la vista assonometrica fornita sul foglio;
- comprenderne la geometria;
- trovare approssimativamente l'orientamento desiderato.

La rotazione manuale dell'utente non deve costituire direttamente la base geometrica delle proiezioni.

L'orientamento manuale serve come strumento interattivo.

Quando possibile, l'orientamento definitivo deve essere ricavato mediante riferimenti geometrici esatti.

---

# 10. Orientamento mediante faccia
Per modelli prevalentemente prismatici il sistema deve consentire di selezionare una faccia planare.
La normale geometrica della faccia può essere utilizzata per definire `front_normal`.
`front_normal` costituisce un riferimento geometrico del `TeachingFrame` e non una direzione di osservazione della camera.
La sola `front_normal` non è sufficiente a determinare completamente l'orientamento del `TeachingFrame`.
Deve essere definito anche un riferimento verticale denominato:
`up_reference`
Da:
- `front_normal`;
- `up_reference`;
deve essere possibile ricavare l'intero orientamento del `TeachingFrame` mediante la costruzione canonica definita nella sezione 7.1.
L'interfaccia può proporre allo studente una scelta visuale di `up_reference` sul piano selezionato.
La geometria deve quindi essere allineata matematicamente mediante snapping e non mediante approssimazione visiva.
La Phase 5 non deve definire la direzione di osservazione della futura vista FRONT.
---
# 11. Orientamento mediante assi geometrici

Il sistema deve supportare modelli nei quali una faccia planare non costituisce un riferimento sufficiente.

Questo include in particolare:

- corpi di rivoluzione;
- modelli assialsimmetrici;
- alberi;
- boccole;
- pulegge;
- componenti cilindrici;
- geometrie con superfici coniche;
- geometrie prevalentemente raccordate.

OrthoLearn deve poter utilizzare un asse geometrico come riferimento di orientamento.

Quando tecnicamente affidabile, il sistema può analizzare le superfici B-Rep per individuare assi candidati attraverso:

- superfici cilindriche;
- superfici coniche;
- superfici toroidali;
- superfici di rivoluzione;
- geometrie coassiali.

L'individuazione automatica deve essere considerata un suggerimento.

L'utente o il docente deve poter confermare l'asse selezionato.
Quando un asse geometrico e un riferimento angolare determinano un orientamento completo, lo strumento deve ricondurre il proprio risultato ai riferimenti geometrici `front_normal` e `up_reference` e utilizzare la stessa costruzione canonica del `TeachingFrame` definita nella sezione 7.1.
Il ramo di orientamento mediante asse non deve introdurre una convenzione alternativa per gli assi X, Y e Z del `TeachingFrame`.

---


## 11.1 Ruolo di allineamento dell'asse geometrico

L'associazione tra un asse geometrico individuato sul modello e il `TeachingFrame` non deve essere implicita.

Nel core deve poter essere rappresentato un ruolo interno:

```text
axis_alignment = X | Y | Z
```

con la seguente semantica:

```text
X -> asse geometrico parallelo a X_T
Y -> asse geometrico parallelo a Y_T
Z -> asse geometrico parallelo a Z_T
```

Tale associazione esprime esclusivamente un vincolo di parallelismo tra la retta geometrica dell'asse e l'asse corrispondente del `TeachingFrame`.

Non stabilisce il verso dell'asse.

In particolare, `axis_alignment = X` non implica ne `A = +X_T` ne `A = -X_T`; analogamente per Y e Z.

Il verso restituito dal kernel geometrico, incluso OCCT, non deve essere utilizzato implicitamente per determinare il segno di un asse del `TeachingFrame`.

La determinazione del senso deve essere trattata separatamente dall'allineamento mediante `ReferenceSense`, definito nella sezione 11.6.

`axis_alignment` stabilisce quale asse del `TeachingFrame` viene vincolato; `ReferenceSense` stabilisce il verso dell'asse positivo del `TeachingFrame` rispetto al vettore geometrico sorgente.

Un senso non risolto deve restare esplicitamente `UNRESOLVED` e non deve essere promosso implicitamente utilizzando il verso restituito dal kernel geometrico.

## 11.2 Mapping didattico dell'interfaccia

L'interfaccia didattica non e tenuta a esporre direttamente allo studente i simboli interni X, Y e Z.

La scelta puo essere presentata mediante ruoli geometrici intuitivi:

```text
HORIZONTAL_IN_FRONT -> X_T
VERTICAL_IN_FRONT   -> Y_T
NORMAL_TO_FRONT     -> Z_T
```

Il mapping tra questi ruoli didattici e `axis_alignment` appartiene al livello di interfaccia o di applicazione e non deve modificare la semantica geometrica del core.

Questi nomi descrivono il ruolo geometrico desiderato nel riferimento didattico e non definiscono una `view_direction`.

## 11.3 Riferimento angolare

Il vettore geometrico sorgente dell'asse deve essere normalizzato:

```text
A = normalize(axis_reference)
```

Dato quindi un riferimento angolare geometrico `angular_reference`, il riferimento utile `R` deve essere la sua componente ortogonale all'asse normalizzata:

```text
R = normalize(
    angular_reference
    - (angular_reference · A) A
)
```

Se la componente di `angular_reference` ortogonale ad `A` e nulla entro la tolleranza geometrica adottata, il riferimento angolare deve essere rifiutato.

La proiezione definita sopra e invariata rispetto alla sostituzione `A -> -A`; pertanto non deve essere utilizzata per introdurre implicitamente un segno dell'asse geometrico.

`axis_alignment` e il riferimento angolare esatto `R` devono fornire i vincoli geometrici necessari per ricondurre il ramo assiale ai riferimenti canonici `front_normal` e `up_reference`.

Il ramo assiale non deve costruire direttamente una terna alternativa del `TeachingFrame`.

La pipeline resta:

```text
axis geometric reference
+ axis_alignment
+ optional angular reference
        |
        v
front_normal
+ up_reference
        |
        v
teaching_frame_from_references()
        |
        v
TeachingFrame
```

## 11.4 Simmetria assiale e sottodeterminazione

Per un corpo perfettamente assialsimmetrico il riferimento angolare puo essere assente quando la rotazione attorno all'asse e geometricamente irrilevante.

In tale caso il sistema deve rappresentare esplicitamente che l'orientamento attorno all'asse e sottodeterminato per simmetria.

Lo stato logico deve quindi distinguere un orientamento completamente determinato da un orientamento assialmente sottodeterminato.

Se una terna completa e necessaria internamente per esigenze computazionali, il sistema puo utilizzare una regola canonica e deterministica di completamento.

Tale completamento deve essere considerato una convenzione computazionale e non una scelta geometrica significativa compiuta dall'utente.

La sottodeterminazione della rotazione attorno all'asse non deve essere confusa con l'indeterminazione del verso lungo l'asse.

Anche un corpo perfettamente assialsimmetrico puo avere estremita geometricamente differenti lungo il proprio asse.

Pertanto la simmetria di rivoluzione, da sola, non autorizza a scegliere implicitamente tra `+A` e `-A`.


## 11.5 AngularAlignment

Il riferimento angolare esatto `R` deve avere un ruolo di allineamento esplicito e distinto da quello dell'asse geometrico.

Nel core deve poter essere rappresentato:

```text
AngularAlignment = X | Y | Z
```

La semantica e analoga a quella di `AxisAlignment`: il valore identifica quale asse del `TeachingFrame` viene vincolato dal riferimento angolare.

Deve sempre valere:

```text
AngularAlignment != AxisAlignment
```

L'allineamento stabilisce esclusivamente quale asse del `TeachingFrame` e vincolato dal riferimento geometrico; non ne stabilisce il senso.

## 11.6 ReferenceSense

Il senso di un riferimento geometrico deve essere rappresentato separatamente dal suo allineamento.

Nel core deve poter essere rappresentato:

```text
ReferenceSense = POSITIVE | NEGATIVE | UNRESOLVED
```

Dato un riferimento geometrico normalizzato `V`, associato mediante il proprio alignment a un asse positivo `target_axis` del `TeachingFrame`, la semantica e:

```text
ReferenceSense.POSITIVE
    -> target_axis = +V

ReferenceSense.NEGATIVE
    -> target_axis = -V

ReferenceSense.UNRESOLVED
    -> target_axis e parallelo a V,
       ma il verso del target_axis non e ancora determinato
```

Questa definizione non utilizza il `TeachingFrame` per definire il senso del vettore sorgente; utilizza invece il vettore geometrico sorgente per determinare, quando il senso e risolto, il verso dell'asse positivo di destinazione.

`alignment` e `sense` sono quindi informazioni indipendenti:

- `alignment` stabilisce quale asse del `TeachingFrame` viene vincolato;
- `sense` stabilisce il verso dell'asse positivo di destinazione rispetto al vettore geometrico sorgente.

`ReferenceSense.UNRESOLVED` deve essere uno stato valido e rappresentabile nel core.

Il verso restituito da OCCT o da qualsiasi altro kernel geometrico non deve trasformare automaticamente `UNRESOLVED` in `POSITIVE` o `NEGATIVE`.

Quando il senso e geometricamente significativo e resta `UNRESOLVED`, il sistema deve conservare esplicitamente l'ambiguita e richiedere una decisione successiva.

## 11.7 Determinazione della terna mediante due riferimenti

Quando l'asse geometrico e il riferimento angolare hanno alignment distinti e sense risolti, essi determinano direttamente due assi del `TeachingFrame`.

Il terzo asse non deve possedere un `ReferenceSense` indipendente.

Deve essere ricavato univocamente imponendo che il `TeachingFrame` sia ortonormale e destrorso.

In particolare:

```text
X_T e Y_T noti -> Z_T = X_T x Y_T

Y_T e Z_T noti -> X_T = Y_T x Z_T

Z_T e X_T noti -> Y_T = Z_T x X_T
```

Il completamento mediante prodotto vettoriale non costituisce una nuova scelta di senso: il verso del terzo asse e conseguenza della destrorsita della terna.

Non deve quindi essere introdotto un terzo sense indipendente.

## 11.8 Condizioni per la conversione canonica

La conversione del ramo assiale verso `front_normal` e `up_reference` deve essere consentita soltanto quando l'orientamento semanticamente necessario e sufficientemente determinato.

Per un orientamento assiale completamente determinato devono essere disponibili almeno:

- `axis_reference` normalizzato in `A`;
- `AxisAlignment`;
- `ReferenceSense` dell'asse risolto;
- `angular_reference` ortogonalizzato e normalizzato in `R`;
- `AngularAlignment`, distinto da `AxisAlignment`;
- `ReferenceSense` del riferimento angolare risolto.

Da questi vincoli devono essere determinati due assi del `TeachingFrame`; il terzo deve essere ottenuto esclusivamente mediante la regola destrorsa definita nella sezione 11.7.

Solo successivamente il risultato deve essere ricondotto ai riferimenti canonici:

```text
front_normal = Z_T
up_reference = Y_T
```

e quindi deve essere utilizzato:

```text
teaching_frame_from_references(
    front_normal,
    up_reference,
)
```

Il ramo assiale non deve introdurre un costruttore alternativo del `TeachingFrame`.

## 11.9 Simmetria e ambiguita del senso

`UNDERDETERMINED_BY_SYMMETRY` e `ReferenceSense.UNRESOLVED` rappresentano due forme di indeterminazione differenti.

`UNDERDETERMINED_BY_SYMMETRY` riguarda la rotazione attorno all'asse quando tale rotazione e geometricamente irrilevante per un corpo perfettamente assialsimmetrico.

`ReferenceSense.UNRESOLVED` riguarda invece il verso dell'asse positivo del `TeachingFrame` rispetto a un riferimento geometrico sorgente.

La sottodeterminazione per simmetria puo essere completata internamente, quando necessario ai calcoli, mediante una regola canonica e deterministica, senza presentare tale completamento come scelta geometrica significativa dell'utente.

La simmetria non deve invece trasformare automaticamente un'ambiguita `+A / -A` in un senso risolto.

## 11.10 Pipeline canonica del ramo assiale

La pipeline logica deve restare:

```text
axis reference
+ axis alignment
+ axis sense

+ angular reference
+ angular alignment
+ angular sense
        |
        v
assi TeachingFrame sufficientemente determinati
        |
        v
terna ortonormale destrorsa completa
        |
        v
front_normal + up_reference
        |
        v
teaching_frame_from_references()
        |
        v
TeachingFrame
```


## 11.11 Base computazionale associata al ModelFrame

Nel caso `angular_state = UNDERDETERMINED_BY_SYMMETRY`, il core puo utilizzare una base computazionale ortonormale associata al `ModelFrame` esclusivamente per completare numericamente il grado di liberta angolare che e gia stato classificato come geometricamente irrilevante per simmetria.

Questo utilizzo non conferisce alcun significato didattico o geometrico privilegiato agli assi del `ModelFrame`.

Il principio generale di indipendenza semantica del `TeachingFrame` dal riferimento originale STEP resta invariato.

La base associata al `ModelFrame` viene utilizzata esclusivamente come riferimento numerico deterministico necessario ai calcoli.

Le fasi precedenti non impongono in generale che gli assi memorizzati in un `ModelFrame` arbitrario costituiscano una terna ortonormale.

Pertanto il completamento canonico descritto in questa sezione puo utilizzare direttamente una base del `ModelFrame` soltanto quando tale base computazionale e esplicitamente disponibile ed e ortonormale entro la tolleranza geometrica prevista.

Se una base ortonormale computazionale associata al `ModelFrame` non e disponibile, il core non deve introdurre implicitamente una procedura di ortonormalizzazione o una nuova convenzione geometrica.

In tale caso il completamento deve essere arrestato oppure deve essere fornita esplicitamente una base computazionale ortonormale secondo un contratto successivamente formalizzato.

## 11.12 Selezione stabile del riferimento canonico

Sia `A` il vettore normalizzato dell'asse geometrico e sia il relativo `axis_sense` gia risolto.

Il vettore orientato associato all'asse del `TeachingFrame` deve essere:

```text
ReferenceSense.POSITIVE -> T = +A
ReferenceSense.NEGATIVE -> T = -A
ReferenceSense.UNRESOLVED -> completamento non consentito
```

Sia quindi disponibile una base computazionale ortonormale:

```text
E = {X_M, Y_M, Z_M}
```

Per ciascun vettore della base si calcola:

```text
s_i = |E_i · T|
s_min = min(s_i)
```

Sono considerati numericamente equivalenti tutti i candidati che soddisfano:

```text
|s_i - s_min| <= orientation_tolerance
```

Tra i candidati equivalenti deve essere utilizzato il tie-break deterministico:

```text
X_M < Y_M < Z_M
```

Il primo candidato secondo tale ordine viene scelto come `C`.

Si calcola quindi:

```text
P0 = C - (C · T) T
P = normalize(P0)
```

Prima della normalizzazione deve essere verificato che:

```text
norm(P0) > orientation_tolerance
```

Se tale condizione non e soddisfatta, il completamento numerico deve essere rifiutato invece di introdurre una direzione arbitraria.

La direzione `P` e una convenzione esclusivamente computazionale e non costituisce un riferimento angolare geometricamente scelto dall'utente.

## 11.13 Completamento ciclico destrorso

Una volta determinati `T` e `P`, la terna numerica completa deve essere costruita secondo la seguente successione ciclica destrorsa:

```text
axis_alignment = X

X_T = T
Y_T = P
Z_T = X_T x Y_T
```

```text
axis_alignment = Y

Y_T = T
Z_T = P
X_T = Y_T x Z_T
```

```text
axis_alignment = Z

Z_T = T
X_T = P
Y_T = Z_T x X_T
```

Il terzo asse continua a essere conseguenza della destrorsita della terna e non possiede un `ReferenceSense` indipendente.

## 11.14 Provenienza del completamento

Il completamento numerico non deve modificare lo stato geometrico dell'orientamento.

Anche dopo la costruzione di una terna numericamente completa devono coesistere logicamente:

```text
angular_state = UNDERDETERMINED_BY_SYMMETRY
```

e un'informazione di provenienza equivalente a:

```text
angular_completion = CANONICAL_COMPUTATIONAL
```

La denominazione concreta del tipo o del campo puo essere stabilita nell'implementazione, ma il core deve distinguere esplicitamente:

- orientamento angolare geometricamente determinato;
- orientamento angolare sottodeterminato per simmetria ma completato numericamente.

`CANONICAL_COMPUTATIONAL` non deve trasformare semanticamente `UNDERDETERMINED_BY_SYMMETRY` in `DETERMINED`.

La convenzione computazionale non deve essere presentata allo studente come un orientamento geometricamente determinato o come una scelta compiuta dall'utente.

## 11.15 Pipeline assialsimmetrica canonica

La pipeline per il caso sottodeterminato per simmetria deve essere:

```text
axis reference
+ AxisAlignment
+ resolved axis ReferenceSense
+ UNDERDETERMINED_BY_SYMMETRY
        |
        v
canonical computational completion
using an explicit orthonormal ModelFrame computational basis
        |
        v
X_T, Y_T, Z_T numerically complete
        |
        v
front_normal = Z_T
up_reference = Y_T
        |
        v
teaching_frame_from_references()
        |
        v
TeachingFrame

+ angular_state remains UNDERDETERMINED_BY_SYMMETRY
+ completion provenance is CANONICAL_COMPUTATIONAL
```

Se `axis_sense = ReferenceSense.UNRESOLVED`, la conversione deve arrestarsi prima del completamento canonico.

La simmetria assiale non deve essere utilizzata per scegliere automaticamente tra `+A` e `-A`.

# 12. Corpi perfettamente assialsimmetrici

Per un corpo perfettamente assialsimmetrico la rotazione attorno all'asse di rivoluzione può essere geometricamente irrilevante.

In tali casi OrthoLearn non deve imporre artificialmente la determinazione di un grado di libertà che non modifica le viste significative.

Il sistema deve poter riconoscere o almeno gestire il fatto che più orientamenti angolari siano geometricamente equivalenti.

Questa caratteristica può essere utilizzata anche a fini didattici per mostrare l'invarianza della forma rispetto alla rotazione attorno all'asse.

---


## 12.1 Evidenza superficiale assiale

Per ogni `CoaxialAxisCandidateGroup` `G_i`, il supporto superficiale assiale deve essere definito esplicitamente come:

```text
axial_support_area(G_i)
    = total_face_area(G_i)
```

L'area totale dell'evidenza superficiale assiale rilevata deve essere:

```text
axial_support_total_area
    = sum_i axial_support_area(G_i)
```

La quota relativa di evidenza superficiale assiale associata a ogni gruppo deve essere:

```text
axial_support_fraction_i
    = axial_support_area(G_i)
      / axial_support_total_area
```

`candidate_count` e `source_types` restano statistiche esclusivamente descrittive e diagnostiche e non devono contribuire al ranking.

In questa fase non devono essere introdotti pesi differenti per `CYLINDER`, `CONE`, `TORUS` o altri tipi di superficie assiale supportati.

## 12.2 Semantica di axial_support_fraction

`axial_support_fraction` rappresenta esclusivamente la quota relativa dell'evidenza superficiale assiale rilevata fra i gruppi coassiali riconosciuti.

Non rappresenta:

```text
quota dell'area totale del modello
confidence
probabilita che l'asse sia quello principale
```

Deve quindi restare semanticamente distinta da qualsiasi futura metrica di confidence.

Se esiste almeno un gruppo valido e il totale e finito e strettamente positivo, le frazioni soddisfano:

```text
0 <= axial_support_fraction_i <= 1
sum_i axial_support_fraction_i = 1
```

## 12.3 Validita dell'area totale e caso vuoto

Se:

```text
groups = ()
```

allora:

```text
ranking = ()
```

Se esiste almeno un gruppo, `axial_support_total_area` deve essere finito e strettamente positivo.

Un valore non finito, nullo o negativo di `axial_support_total_area` deve causare il rifiuto del ranking.

Non deve essere utilizzata una tolleranza dimensionless per decidere se un'area fisica e positiva.

## 12.4 Tolleranza e formazione dei ranking levels

La tolleranza numerica baseline e versionata per la formazione dei livelli di ranking e:

```text
AXIS_SUPPORT_FRACTION_TOLERANCE = 1e-9
```

Questa tolleranza e dimensionless e serve esclusivamente alla formazione dei ranking levels.

Non costituisce una soglia di confidence.

I ranking levels devono essere costruiti mediante la seguente procedura ancorata:

```text
1. ordinare i gruppi per axial_support_fraction decrescente;

2. il gruppo con frazione massima apre un ranking level
   e la sua frazione diventa level_anchor;

3. un gruppo successivo appartiene al livello corrente se:

   |fraction(group) - level_anchor|
       <= AXIS_SUPPORT_FRACTION_TOLERANCE

4. altrimenti apre un nuovo ranking level
   e la propria frazione diventa il nuovo level_anchor.
```

La formazione dei livelli non deve utilizzare chaining transitivo dei confronti pairwise entro tolleranza.

L'appartenenza al livello deve essere sempre valutata rispetto al `level_anchor` del livello corrente.

## 12.5 Semantica dei pareggi

Tutti i gruppi appartenenti allo stesso ranking level hanno semanticamente lo stesso rango.

All'interno dello stesso livello non deve essere introdotto alcun tie-break geometrico o semantico basato su:

```text
candidate_count
source_types
ordine OCCT
ordine di scansione
ModelFrame
verso dell'asse
```

Un eventuale ordine tecnico necessario per serializzazione, memorizzazione o presentazione non deve essere interpretato come ranking.

I test e le API che descrivono un ranking level devono quindi trattare i gruppi del medesimo livello come semanticamente equivalenti.

## 12.6 Ranking geometrico e selezione dell'asse

Il ranking comunica esclusivamente quale retta geometrica e maggiormente supportata, in termini relativi, dalle superfici assiali rilevate.

Deve rimanere valido il contratto:

```text
ranking geometrico
    != selezione dell'asse principale
```

Il ranking non introduce:

```text
confidence threshold
automatic selection
automatic TeachingFrame
```

La conferma dell'asse resta responsabilita dell'utente/docente o di una futura modalita esplicitamente autorizzata dall'architettura.

L'esistenza di un livello di ranking superiore non autorizza il core a modificare `AxisAlignment`, `ReferenceSense` o il `TeachingFrame`.

## 12.7 Nessun representative_axis implicito

Il ranking opera esclusivamente sui `CoaxialAxisCandidateGroup`.

In questa fase non deve essere costruito un `representative_axis` per un gruppo.

In particolare e vietato utilizzare implicitamente il primo `Axis3D` del gruppo come asse rappresentativo.

La definizione futura di una retta rappresentativa, se necessaria, deve essere oggetto di un contratto esplicito separato dal ranking.


## 12.8 Semantica della retta rappresentativa coassiale

Un `CoaxialRepresentativeAxis` rappresenta una singola retta geometrica di consenso derivata da tutte le evidenze appartenenti a un `CoaxialAxisCandidateGroup`.

Deve restare valido:

```text
representative axis
    != selected principal axis
    != ReferenceSense
    != AxisAlignment
    != TeachingFrame
```

Il rappresentante e una retta geometricamente non orientata.

L'eventuale verso numerico richiesto da `Axis3D` e esclusivamente una convenzione computazionale e non possiede significato didattico.

E vietato costruire il rappresentante utilizzando implicitamente:

```text
group.candidates[0].axis
```

La costruzione deve utilizzare tutte le evidenze del gruppo e deve essere indipendente dall'ordine dei candidati.

## 12.9 Evidenze e pesi geometrici

Per ogni candidato `i` si definiscono:

```text
u_i = normalized candidate direction
p_i = candidate axis origin
w_i = face_area
```

Ogni `w_i` deve essere finito e strettamente positivo.

Si definisce:

```text
W = sum_i w_i
```

e anche `W` deve essere finito e strettamente positivo.

`face_area` viene utilizzata esclusivamente come peso geometrico del consenso.

`candidate_count` e `source_types` restano informazioni descrittive e diagnostiche e non devono essere utilizzate nella costruzione della retta rappresentativa.

Non devono essere introdotti coefficienti differenti per `CYLINDER`, `CONE`, `TORUS` o altri tipi di superficie.

## 12.10 Tensore di orientamento pesato

La direzione geometrica di consenso non deve essere ottenuta canonicalizzando separatamente i versi dei singoli candidati.

Deve essere costruito il tensore di orientamento pesato:

```text
M = (1/W) sum_i w_i (u_i u_i^T)
```

Poiche:

```text
(-u_i)(-u_i)^T = u_i u_i^T
```

il tensore `M` e intrinsecamente invariante rispetto alla trasformazione:

```text
u_i -> -u_i
```

sia per un singolo candidato sia per qualsiasi sottoinsieme o per tutti i candidati simultaneamente.

Questa invarianza non introduce e non risolve alcun `ReferenceSense`.

## 12.11 Direzione dominante e unicita numerica

Siano gli autovalori del tensore simmetrico `M` ordinati come:

```text
lambda_1 >= lambda_2 >= lambda_3
```

La direzione geometrica rappresentativa `d_raw` e l'autovettore unitario associato a `lambda_1`.

La direzione dominante e accettabile soltanto se e numericamente unica.

Utilizzando la tolleranza direzionale dimensionless gia versionata:

```text
AXIS_DIRECTION_TOLERANCE
```

deve essere verificato:

```text
lambda_1 - lambda_2 > AXIS_DIRECTION_TOLERANCE
```

Se questa condizione non e soddisfatta, la costruzione del rappresentante deve essere rifiutata invece di scegliere arbitrariamente un autovettore.

Questa verifica e una condizione di unicita numerica della direzione geometrica e non costituisce una confidence metric.

## 12.12 Canonicalizzazione esclusivamente computazionale del verso

Solo dopo aver determinato la retta non orientata mediante il tensore `M`, il verso numerico dell'autovettore puo essere canonicalizzato per costruire un `Axis3D` deterministico.

Sia:

```text
a_max = max(|d_x|, |d_y|, |d_z|)
```

Le componenti sono considerate equivalenti per la scelta della componente dominante quando:

```text
a_max - |d_k| <= AXIS_DIRECTION_TOLERANCE
```

Tra componenti equivalenti il tie-break computazionale e:

```text
X < Y < Z
```

Scelta la componente dominante `k`:

```text
d_k > 0 -> d = d_raw
d_k < 0 -> d = -d_raw
```

Il risultato deve conservare un'informazione semantica equivalente a:

```text
direction_orientation = COMPUTATIONAL_CANONICAL
```

Questo verso non deve essere interpretato, esportato o propagato come:

```text
ReferenceSense.POSITIVE
```

`COMPUTATIONAL_CANONICAL` serve esclusivamente a fornire una rappresentazione numerica deterministica della stessa retta non orientata.

## 12.13 Consenso della posizione della retta

Per ogni candidato deve essere calcolato il punto della sua retta piu vicino all'origine numerica:

```text
q_i = p_i - (p_i dot u_i)u_i
```

Questa quantita e invariante rispetto a:

```text
u_i -> -u_i
```

e rispetto a una traslazione dell'origine del candidato lungo la propria retta:

```text
p_i -> p_i + lambda u_i
```

Il consenso pesato della posizione deve essere:

```text
q_raw = (1/W) sum_i w_i q_i
```

Una volta determinata la direzione geometrica `d`, l'origine numerica del rappresentante deve essere:

```text
p_rep = q_raw - (q_raw dot d)d
```

La retta rappresentativa numerica e quindi:

```text
representative_axis = Axis3D(
    origin=p_rep,
    direction=d
)
```

## 12.14 Provenienza e validazione finale

Il risultato deve conservare una provenienza equivalente a:

```text
construction = AREA_WEIGHTED_GEOMETRIC_CONSENSUS
direction_orientation = COMPUTATIONAL_CANONICAL
```

Dopo la costruzione deve essere verificato, per ogni candidato del gruppo:

```text
axes_are_coincident(
    representative_axis,
    candidate.axis
)
```

La validazione deve utilizzare esclusivamente le tolleranze geometriche gia approvate:

```text
AXIS_DIRECTION_TOLERANCE
AXIS_LOCATION_TOLERANCE
```

Se anche un solo candidato fallisce la validazione, la costruzione deve essere rifiutata.

Le tolleranze non devono essere ampliate automaticamente.

## 12.15 Invarianze richieste del consenso geometrico

La costruzione deve essere testata per le seguenti invarianze o equivarianze:

1. permutazione dell'ordine dei candidati;
2. inversione del verso di uno o piu `u_i`;
3. inversione simultanea del verso di tutti gli `u_i`;
4. suddivisione B-Rep della stessa evidenza in piu candidati con conservazione dell'area totale;
5. traslazione degli origin dei candidati lungo le rispettive rette;
6. uniform scaling positivo del modello.

Per uno scaling uniforme positivo di fattore `s`:

```text
p_i' = s p_i
w_i' = s^2 w_i
```

il tensore normalizzato `M` deve rimanere invariato, la direzione geometrica deve rappresentare la stessa orientazione non orientata e deve valere:

```text
p_rep' = s p_rep
```

La suddivisione di una singola evidenza in piu evidenze geometricamente identiche, con somma delle aree invariata, non deve modificare il risultato.

## 12.16 Separazione da ranking e semantica didattica

Ranking e costruzione del rappresentante sono due operazioni indipendenti sullo stesso `CoaxialAxisCandidateGroup`:

```text
CoaxialAxisCandidateGroup
       |
       +-- axial_support_fraction
       |      -> ranking levels
       |
       +-- area-weighted geometric consensus
              -> CoaxialRepresentativeAxis
```

La costruzione del rappresentante non deve consultare il `ModelFrame`.

Non deve dipendere esplicitamente da `candidate_count` o `source_types`.

Resta vietata la pipeline:

```text
top-ranked representative
        -> automatic principal axis
```

Un gruppo top-ranked e la sua retta rappresentativa costituiscono soltanto un suggerimento geometrico.

Prima di entrare nella semantica della Phase 5 sono ancora richieste la conferma dell'utente/docente e le eventuali decisioni esplicite su `AxisAlignment` e `ReferenceSense`.

La direzione `COMPUTATIONAL_CANONICAL` non deve essere propagata verso `ReferenceSense`.

# 13. Corpi quasi assialsimmetrici

Un modello può possedere un corpo principale assialsimmetrico ma contenere caratteristiche che rompono la simmetria, quali:

- fori radiali;
- cave;
- linguette;
- piani fresati;
- scanalature;
- fori trasversali;
- elementi sporgenti.

In questi casi la sola direzione dell'asse non determina completamente la vista principale.

Il sistema deve permettere di definire anche l'orientamento angolare attorno all'asse.

Una volta definito l'asse principale, l'interfaccia deve poter temporaneamente vincolare la manipolazione del modello alla sola:

rotazione attorno all'asse.

Questo evita modifiche accidentali agli altri gradi di libertà.

---


## 13.1 ViewFrame e convenzione della vista FRONT

`ViewFrame` descrive il sistema di riferimento geometrico di una singola vista ortografica ed e distinto dal `TeachingFrame`.

Per la vista FRONT e congelata la convenzione:

```text
FRONT.right          = +X_T
FRONT.up             = +Y_T
FRONT.view_direction = -Z_T
```

`view_direction` e definito come il vettore orientato dall'osservatore verso l'oggetto, cioe nel verso nel quale l'osservatore guarda.

Il lato dell'osservatore rispetto al modello e invece descritto dalla quantita derivata:

```text
view_normal = -view_direction
            = right × up
```

`view_normal` non costituisce un grado di liberta indipendente e non deve essere memorizzato o scelto in modo incoerente rispetto a `right`, `up` e `view_direction`.

## 13.2 Invarianti geometriche di ViewFrame

Ogni `ViewFrame` deve soddisfare:

```text
||right|| = 1
||up|| = 1
||view_direction|| = 1

right · up = 0
right · view_direction = 0
up · view_direction = 0

right × up = -view_direction
```

Di conseguenza:

```text
view_normal = right × up
            = -view_direction
```

## 13.3 Le sei viste canoniche

Dato un `TeachingFrame` con assi `X_T`, `Y_T`, `Z_T`, le sei viste canoniche sono congelate come segue:

```text
FRONT:
right          = +X_T
up             = +Y_T
view_direction = -Z_T

REAR:
right          = -X_T
up             = +Y_T
view_direction = +Z_T

RIGHT:
right          = -Z_T
up             = +Y_T
view_direction = -X_T

LEFT:
right          = +Z_T
up             = +Y_T
view_direction = +X_T

TOP:
right          = +X_T
up             = -Z_T
view_direction = -Y_T

BOTTOM:
right          = +X_T
up             = +Z_T
view_direction = +Y_T
```

FRONT e REAR hanno direzioni di osservazione opposte; RIGHT e LEFT hanno direzioni di osservazione opposte; TOP e BOTTOM hanno direzioni di osservazione opposte.

## 13.4 Origine delle viste canoniche

Per ogni vista canonica:

```text
ViewFrame.origin = TeachingFrame.origin
```

Questa origine e esclusivamente il riferimento matematico delle coordinate della vista.

Non rappresenta la posizione della camera e non rappresenta necessariamente il futuro piano fisico del cubo delle proiezioni.

## 13.5 Coordinate cartesiane geometriche della vista

Per un punto tridimensionale `P` si definisce:

```text
R = P - ViewFrame.origin

x_view = R · right
y_view = R · up
```

`x_view` e `y_view` sono coordinate cartesiane geometriche.

In particolare `+y_view` e sempre orientato nella direzione `up` del `ViewFrame`.

Queste coordinate non devono essere confuse con coordinate pixel, SVG, canvas o di altri sistemi grafici nei quali l'asse verticale puo essere orientato in verso opposto.

Qualunque conversione da coordinate geometriche di vista a coordinate grafiche appartiene agli adapter o al rendering e non al `ViewFrame`.

## 13.6 Semantica di view_depth

Puo essere definita la coordinata:

```text
view_depth = R · view_direction
```

`view_depth` cresce nella direzione di osservazione, cioe nel verso dall'osservatore verso l'oggetto.

`view_depth` non rappresenta una distanza positiva dall'osservatore.

In Phase 7 `view_depth` non determina visibilita, hidden-line removal, clipping o ordinamento delle superfici.

## 13.7 Separazione da layout e rendering

Deve rimanere rigorosamente valido:

```text
ViewFrame geometry
    != first-angle sheet layout
```

`ViewFrame` non deve contenere concetti relativi a:

```text
FIRST_ANGLE
THIRD_ANGLE
sheet_position
above_front
below_front
left_of_front
right_of_front
pixel coordinates
SVG coordinates
canvas coordinates
```

La convenzione di layout sul foglio appartiene esclusivamente alla futura fase di layout prevista dall'architettura.

## 13.8 ViewKind e indipendenza dalla Phase 6

La Phase 7 introduce semanticamente:

```text
ViewKind =
    FRONT
    REAR
    RIGHT
    LEFT
    TOP
    BOTTOM
```

La costruzione canonica ha il contratto logico:

```text
canonical_view_frame(
    teaching_frame: TeachingFrame,
    view_kind: ViewKind,
) -> ViewFrame
```

`canonical_view_frame()` riceve esclusivamente un `TeachingFrame` gia risolto e un `ViewKind`.

La Phase 7 non deve consultare o dipendere da:

```text
AxisCandidate
CoaxialAxisCandidateGroup
axial_support_fraction
CoaxialRepresentativeAxis
COMPUTATIONAL_CANONICAL
```

Non e ammessa alcuna pipeline automatica `CoaxialRepresentativeAxis -> ViewFrame`.

## 13.9 Derivazione dal TeachingFrame e confine della Phase 7

Tutte le sei viste devono essere derivate esclusivamente dagli assi `X_T`, `Y_T`, `Z_T` e dall'origine del `TeachingFrame` ricevuto.

Non devono essere utilizzati assi cartesiani globali hard-coded per costruire le viste canoniche.

I test della Phase 7 devono includere almeno un `TeachingFrame` arbitrariamente ruotato rispetto agli assi globali e verificare che tutte le sei viste ruotino coerentemente con esso.

Il confine operativo della Phase 7 e congelato come:

```text
7.1 Architecture v1.7
    ViewFrame semantics + sign convention

7.2 ViewFrame primitive
    validation + derived view_normal

7.3 ViewKind

7.4 canonical_view_frame(
        TeachingFrame,
        ViewKind
    )

7.5 invariants and six canonical-view tests

7.6 audit + full regression + freeze Phase 7
```

La proiezione operativa di punti, vertici ed edge non appartiene alla Phase 7.

Essa resta responsabilita della Phase 8 - Proiezione matematica elementare.

Il layout first-angle resta responsabilita della fase di layout gia prevista dall'architettura e non deve essere anticipato nella Phase 7.

# 14. Assi del TeachingFrame

L'interfaccia deve poter mostrare o nascondere gli assi:

- X;
- Y;
- Z;

del `TeachingFrame`.

La visualizzazione deve essere controllabile mediante comando ON/OFF.

Gli assi hanno funzione esclusivamente:

- didattica;
- di orientamento;
- di verifica.

Non costituiscono geometria del componente.

Non devono comparire automaticamente negli output tecnici finali salvo esplicita richiesta.

---


## 14.1 Spazio cartesiano ambiente comune

La Phase 8 opera su punti tridimensionali e `ViewFrame` rappresentati nello stesso spazio cartesiano ambiente.

Devono appartenere allo stesso spazio numerico:

```text
P
ViewFrame.origin
ViewFrame.right
ViewFrame.up
ViewFrame.view_direction
```

Normalmente tale spazio coincide con lo spazio numerico nel quale e rappresentata la geometria del modello.

`TeachingFrame` e `ViewFrame` sono frame geometrici immersi in questo spazio ambiente.

La Phase 8 non deve trasformare preventivamente `P` in coordinate locali del `TeachingFrame`.

Deve essere evitata qualsiasi doppia trasformazione implicita del punto.

## 14.2 Handedness della base di vista

Resta congelata dalla v1.7 la relazione:

```text
right × up = -view_direction
```

Pertanto la terna ordinata:

```text
(right, up, view_direction)
```

e ortonormale ma sinistrorsa.

La matrice avente come colonne:

```text
[right, up, view_direction]
```

non deve essere trattata implicitamente come una matrice di rotazione propria appartenente a `SO(3)`.

Quando e necessaria una terna destrorsa e disponibile la quantita derivata:

```text
view_normal = -view_direction
right × up = view_normal
```

## 14.3 ViewCoordinates e trasformazione di coordinate

La Phase 8 introduce semanticamente:

```text
ViewCoordinates
    x_view: finite float
    y_view: finite float
    view_depth: finite float
```

Per un punto `P` e un `ViewFrame` nello stesso spazio cartesiano ambiente:

```text
O = ViewFrame.origin
R = P - O

x_view     = R · right
y_view     = R · up
view_depth = R · view_direction
```

L'API canonica e:

```text
view_coordinates(
    point: Point3D,
    view_frame: ViewFrame,
) -> ViewCoordinates
```

## 14.4 ViewPoint2D e proiezione ortografica

La Phase 8 introduce inoltre:

```text
ViewPoint2D
    x: finite float
    y: finite float
```

La proiezione ortografica elementare elimina esclusivamente la coordinata di profondita:

```text
project(P) = (x_view, y_view)
```

L'API e:

```text
project_point_orthographic(
    point: Point3D,
    view_frame: ViewFrame,
) -> ViewPoint2D
```

`project_point_orthographic()` deve utilizzare semanticamente `view_coordinates()` come sorgente canonica della matematica e non deve duplicare indipendentemente le formule di trasformazione.

`x_view` e `y_view` non devono dipendere da `view_depth`.

Non devono essere introdotti `focal_length`, `camera_distance`, `field_of_view`, divisioni per profondita o altre formule prospettiche.

## 14.5 Invarianti elementari, profondita e ricostruzione

Per:

```text
P = ViewFrame.origin
```

deve risultare:

```text
x_view = 0
y_view = 0
view_depth = 0
ViewPoint2D = (0, 0)
```

Per ogni scalare reale `lambda`:

```text
P' = P + lambda view_direction
```

deve valere:

```text
x_view(P') = x_view(P)
y_view(P') = y_view(P)
view_depth(P') = view_depth(P) + lambda
```

Questa invarianza lungo `view_direction` e la proprieta elementare della proiezione ortografica.

Piu in generale, per:

```text
P' = P + a right + b up + c view_direction
```

deve risultare:

```text
x_view'     = x_view + a
y_view'     = y_view + b
view_depth' = view_depth + c
```

Deve inoltre valere la ricostruzione cartesiana:

```text
P =
    O
    + x_view right
    + y_view up
    + view_depth view_direction
```

La validita di questa decomposizione non implica che la base sia destrorsa.

`view_depth` cresce nella direzione dall'osservatore verso l'oggetto e non rappresenta una distanza positiva dall'osservatore.

In Phase 8 `view_depth` non determina visibilita, occlusione o hidden-line removal.

## 14.6 Invarianza rispetto a un moto rigido globale

Le coordinate di vista devono dipendere esclusivamente dalla relazione geometrica tra il punto e il `ViewFrame`, non dall'origine o dagli assi cartesiani globali.

Per qualsiasi rotazione ortogonale propria `Q` e qualsiasi traslazione `t`:

```text
P' = QP + t
O' = QO + t

right'          = Q right
up'             = Q up
view_direction' = Q view_direction
```

deve risultare, entro la tolleranza numerica appropriata:

```text
x_view'     = x_view
y_view'     = y_view
view_depth' = view_depth
```

I test devono includere un `ViewFrame` arbitrariamente orientato rispetto agli assi globali.

## 14.7 Scaling uniforme e conservazione delle unita

Per uno scaling uniforme positivo di fattore `s`, applicato a `P` e `ViewFrame.origin` lasciando invariati i versori della vista:

```text
x_view'     = s x_view
y_view'     = s y_view
view_depth' = s view_depth
```

e:

```text
ViewPoint2D' = s ViewPoint2D
```

`ViewCoordinates` e `ViewPoint2D` conservano l'unita di lunghezza dello spazio geometrico di input.

Se `P` e `ViewFrame.origin` sono espressi in millimetri, anche `x_view`, `y_view`, `view_depth`, `ViewPoint2D.x` e `ViewPoint2D.y` sono espressi in millimetri.

La Phase 8 non deve introdurre:

```text
normalization
drawing scale
unit conversion
pixel conversion
screen scaling
```

## 14.8 Validazione degli input e responsabilita del ViewFrame

Un `Point3D` deve contenere esattamente tre componenti finite.

Devono essere rifiutati punti con dimensione diversa da tre o contenenti `NaN`, `+inf` o `-inf`.

`ViewCoordinates` e `ViewPoint2D` devono contenere esclusivamente valori finiti.

La Phase 8 riceve un `ViewFrame` gia valido e non deve duplicare la validazione delle invarianti geometriche appartenenti alla Phase 7.

Deve quindi restare valido:

```text
Phase 8 trusts valid ViewFrame
```

`view_coordinates()` e `project_point_orthographic()` ricevono un `ViewFrame` gia determinato; non devono ricevere `TeachingFrame` o `ViewKind` per selezionare autonomamente la vista.

## 14.9 Confini della proiezione matematica elementare

La Phase 8 resta rigorosamente separata da:

```text
visibility
hidden-line removal
HLR
occlusion
CAD topology projection
TopoDS_Vertex
TopoDS_Edge
B-Rep edge projection
clipping
FIRST_ANGLE
THIRD_ANGLE
sheet layout
rendering
pixel coordinates
SVG coordinates
canvas coordinates
```

Il modulo matematico di proiezione non deve importare `OCP`, `OCCT`, `TopoDS` o `BRep`.

La Phase 8 deve poter essere testata senza kernel CAD.

Non deve inoltre dipendere dai tipi di riconoscimento della Phase 6 quali `AxisCandidate`, `CoaxialAxisCandidateGroup`, `CoaxialRepresentativeAxis`, `ReferenceSense`, `AxisAlignment` o `axial_support_fraction`.

## 14.10 Confine operativo della Phase 8

La Phase 8 e congelata come:

```text
8.1 Architecture v1.8

8.2 ViewCoordinates + ViewPoint2D

8.3 view_coordinates()

8.4 project_point_orthographic()

8.5 invariants
    - origin
    - right/up/depth translations
    - invariance along view_direction
    - reconstruction
    - arbitrary ViewFrame
    - global rigid-motion invariance
    - uniform positive scaling
    - no global-axis dependence
    - unit preservation

8.6 audit + full regression + freeze
```

I confronti delle identita floating-point devono utilizzare tolleranze numeriche appropriate.

La proiezione di vertici, edge e topologia CAD resta fuori dalla Phase 8.


## 14.11 Roadmap aggiornata dopo Architecture v1.9

L'introduzione della CAD wireframe projection costituisce una nuova Phase 9 e rinumera le fasi successive.

```text
Phase 8  - mathematical point projection
Phase 9  - CAD wireframe projection
Phase 10 - Hidden Line Removal
Phase 11 - View2D
...
```

La rinumerazione prosegue coerentemente per tutte le fasi successive.

# 15. Phase 9 - CAD wireframe projection

## 15.1 Roadmap e separazione dei rami

La Phase 9 introduce la proiezione wireframe parametrica della topologia CAD.

CAD wireframe projection e Hidden Line Removal sono rami distinti:

```text
TopoDS_Shape + ViewFrame
        |
        +-- Phase 9:
        |     WireframeProjection
        |
        +-- Phase 10:
              HLR result
```

WireframeProjection non costituisce input geometrico obbligatorio del futuro HLR.
Il futuro HLR continua a operare direttamente sulla geometria 3D/B-Rep e sul riferimento di vista.
WireframeProjection e HLR result potranno convergere successivamente nella costruzione di View2D e nel mapping di provenienza.

## 15.2 Input e spazio cartesiano ambiente

La Phase 9 riceve:

```text
TopoDS_Shape
ViewFrame
```

Il ViewFrame e gia valido e determinato.
La Phase 9 non seleziona TeachingFrame o ViewKind.

Ogni punto CAD deve essere valutato nello stesso spazio cartesiano ambiente del ViewFrame.

Per un edge, C_e(u) indica il punto tridimensionale ambiente della curva sorgente, con tutte le TopLoc_Location rilevanti applicate esattamente una volta.

Sono vietati entrambi gli errori:

```text
evaluation in local coordinates
without Location

already located geometry
+ Location applied a second time
```

La enumerazione deve preservare le Location cumulative delle subshape.
I test devono includere almeno una Location gerarchica/cumulativa, per esempio una shape padre traslata o ruotata contenente lo edge, e verificare la assenza di double application della Location.

## 15.3 Identita topologica locale

La identita delle subshape segue la semantica OCCT equivalente a TopoDS_Shape::IsSame:

```text
same TShape + same Location
    -> stessa entita topologica locale
```

Una Orientation differente non crea una nuova entita topologica unica.
La enumerazione puo seguire la semantica di TopTools_IndexedMapOfShape.

Un edge condiviso da piu facce compare una sola volta.
Due edge topologicamente distinti restano distinti anche se geometricamente coincidenti.
La Phase 9 non esegue geometric edge merging.

La TopAbs_Orientation eventualmente contenuta nella istanza unica conservata nel map non ha significato semantico in ProjectedCadEdge.
Il futuro orientamento rispetto a wire o contorni dovra usare una nozione distinta di incidence/coedge.

## 15.4 Indici locali e riferimenti runtime

La Phase 9 usa:

```text
vertex_index
edge_index
```

Gli indici sono locali alla singola elaborazione e non sono persistent ID, STEP entity ID, stable ID across reloads o stable ID across OCCT versions.

source_vertex e source_edge sono riferimenti OCCT runtime/transitori.
Non sono persistent ID e non fanno parte di un futuro contratto di serializzazione.

## 15.5 ProjectedCadVertex

Tipo concettuale:

```text
ProjectedCadVertex
    topology_index
    source_vertex
    point: ViewPoint2D
```

Per il punto ambiente P_v:

```text
point =
    project_point_orthographic(
        P_v,
        view_frame
    )
```

La Phase 9 delega la matematica 3D -> 2D alla Phase 8 e non duplica i prodotti scalari del ViewFrame.

## 15.6 Curva ambiente e dominio parametrico sorgente

Per ogni edge non degenere con curva 3D valida:

```text
C_e(u)
u in [parameter_first, parameter_last]
```

C_e(u) rappresenta il punto ambiente correttamente localizzato.

Il dominio sorgente viene preservato:

```text
ProjectedCadEdge.parameter_first
    = source first parameter

ProjectedCadEdge.parameter_last
    = source last parameter
```

La Phase 9 non deve reparameterize, normalize to [0,1], rescale parameters o reverse parameter domain automatically.
Il dominio non viene invertito in funzione di TopAbs_Orientation.

## 15.7 ProjectedCadEdge

Tipo concettuale:

```text
ProjectedCadEdge
    topology_index
    source_edge
    parameter_first
    parameter_last
    point_at(u)
```

La semantica congelata e:

```text
point_at(u)
=
project_point_orthographic(
    ambient_source_curve_point(u),
    view_frame
)
```

equivalentemente:

```text
gamma_e(u)
=
project_point_orthographic(
    C_e(u),
    ViewFrame
)
```

project_point_orthographic() resta la sorgente canonica della matematica 3D -> 2D.
La rappresentazione e parametricamente esatta entro la aritmetica floating-point e lo evaluatore OCCT, ma non implica classificazione analitica 2D.

## 15.8 Edge degeneri, curve mancanti e failure esplicito

La Phase 9 distingue tre casi:

```text
A. BRep_Tool.Degenerated(edge) == True
   -> edge omitted from projected_edges
   -> local edge index recorded in
      degenerated_edge_indices

B. non-degenerate edge
   + finite evaluable 3D curve
   + finite parameter interval
   -> ProjectedCadEdge

C. non-degenerate edge
   + missing/non-evaluable 3D curve
   or invalid/non-finite parameter domain
   -> explicit projection failure
```

La Phase 9 non deve tentare automaticamente di costruire, ricostruire o riparare la curva 3D.
Non deve invocare automaticamente BuildCurves3d.
Qualunque futura normalization/repair della B-Rep appartiene a una responsabilita esplicita e separata.

## 15.9 Collasso geometrico della proiezione

Un edge 3D non degenere la cui proiezione collassa geometricamente in un punto deve rimanere un ProjectedCadEdge.

```text
topologically degenerated edge
    -> omitted + recorded

non-degenerate edge whose projection collapses
    -> retained ProjectedCadEdge
```

La Phase 9 non introduce una nuova tolleranza decisionale per eliminare o convertire automaticamente tale edge.

## 15.10 Nessun merging o nuova topologia 2D

Due edge topologicamente distinti e geometricamente coincidenti restano record distinti.

Se due edge si intersecano soltanto dopo la proiezione:

```text
gamma_A(u_a) = gamma_B(u_b)
```

la Phase 9 non crea new vertex, edge split o new topology.
La topologia rimane quella del B-Rep sorgente.

## 15.11 WireframeProjection

Il risultato complessivo e:

```text
WireframeProjection
    view_frame
    vertices
    edges
    degenerated_edge_indices
```

view_frame lega inequivocabilmente il risultato alla vista che lo ha prodotto.
vertices contiene i vertici CAD topologicamente unici proiettati.
edges contiene gli edge CAD topologicamente unici, non degeneri e proiettabili.
degenerated_edge_indices conserva gli indici locali degli edge topologicamente degeneri omessi.

WireframeProjection rappresenta tutti gli edge topologici proiettabili, non soltanto quelli visibili.

## 15.12 Confini della Phase 9

La Phase 9 non introduce:

```text
sampling
sample_count
polyline
tessellation
mesh
chord tolerance
angular deflection
LineSegment2D
CircularArc2D
EllipseArc2D
BSpline2D
geometric edge merging
2D topology creation
VISIBLE
HIDDEN
OCCLUDED
SILHOUETTE
CONTOUR
ray casting
z-buffer
visibility classification
clipping
FIRST_ANGLE
THIRD_ANGLE
sheet layout
drawing scale
pixel coordinates
SVG coordinates
canvas coordinates
```

A differenza della Phase 8, la Phase 9 puo dipendere da OCP/OCCT.
geometry/projection.py deve restare indipendente dal kernel CAD.

## 15.13 Piano operativo congelato

```text
9.1 Architecture v1.9

9.2 CAD topology enumeration
    - IsSame identity
    - unique vertices
    - unique edges
    - local topology indices
    - cumulative Location
    - degenerated-edge handling

9.3 ProjectedCadVertex

9.4 ProjectedCadEdge
    - source trimmed parameter domain
    - ambient curve evaluation
    - point_at(u)
    - Phase 8 delegation

9.5 WireframeProjection

9.6 invariants
    - shared-edge deduplication
    - distinct coincident topological edges preserved
    - nested/cumulative TopLoc_Location
    - no double application of Location
    - parameter-domain preservation
    - runtime source identity is non-persistent
    - edge Orientation does not affect unique-edge identity
    - collapsed orthographic projection retained
    - arbitrary ViewFrame
    - no geometric merging
    - no tessellation
    - no visibility

9.7 audit + full regression + freeze
```

I confronti floating-point usano tolleranze numeriche appropriate.
La Phase 9 non introduce una nuova tolleranza geometrica decisionale per eliminare edge con proiezione collassata.

# 16. Phase 10 - exact Hidden Line Removal

## 16.1 Scopo e input

La Phase 10 calcola le parti visibili e nascoste della rappresentazione ortografica usando lo exact B-Rep Hidden Line Removal di OCCT.

Input:

```text
TopoDS_Shape
ViewFrame
```

Il ViewFrame e gia valido e gia scelto.
La Phase 10 non riceve TeachingFrame, ViewKind, AxisCandidate, ranking o WireframeProjection.

## 16.2 Ramo indipendente dalla wireframe projection

Phase 9 e Phase 10 restano due rami distinti:

```text
TopoDS_Shape + ViewFrame
        |
        +-- Phase 9  -> WireframeProjection
        |
        +-- Phase 10 -> ExactHlrResult
```

WireframeProjection non e input geometrico dello HLR.
Lo HLR deve operare direttamente sul B-Rep 3D sorgente e sul ViewFrame.

## 16.3 Projector ortografico canonico

Dal ViewFrame:

```text
view_normal = -view_direction
view_normal = right x up
```

Il projector OCCT viene costruito dal ViewFrame come:

```text
origin     = ViewFrame.origin
XDirection = ViewFrame.right
YDirection = ViewFrame.up
Direction  = ViewFrame.view_normal
           = -ViewFrame.view_direction
```

cioe mediante gp_Ax2(origin, view_normal, right) e HLRAlgo_Projector.

HLRAlgo_Projector.Project() usato standalone non deve essere utilizzato come oracle per dedurre le coordinate numeriche finali della geometria HLR estratta. Il contratto delle coordinate Phase 10 riguarda la pipeline exact HLR completa e il risultato di HLRBRep_HLRToShape.

La costruzione canonica e concettualmente:

```text
gp_Ax2(
    ViewFrame.origin,
    ViewFrame.view_normal,
    ViewFrame.right,
)
```

Poiche right x up = view_normal, il sistema OCCT del projector e destro e il suo asse Y coincide con ViewFrame.up.

Il projector HLR e ortografico:

```text
HLRAlgo_Projector(gp_Ax2(...))
```

La Phase 10 non introduce prospettiva.

## 16.4 Exact HLR kernel

Il kernel canonico della Phase 10 e:

```text
HLRBRep_Algo
```

Non e ammesso sostituirlo implicitamente con:

```text
HLRBRep_PolyAlgo
HLRBRep_PolyHLRToShape
mesh-based HLR
z-buffer
ray casting
```

La Phase 10 e quindi un exact B-Rep HLR, entro le tolleranze e la aritmetica del kernel OCCT.

## 16.5 Sequenza canonica di calcolo

La sequenza logica congelata e:

```text
algorithm = HLRBRep_Algo()

algorithm.Add(
    source_shape,
    nbIso = 0,
)

algorithm.Projector(projector)
algorithm.Update()
algorithm.Hide()
```

nbIso = 0 e obbligatorio nella Phase 10: le isoparametriche non fanno parte della rappresentazione ortografica richiesta da OrthoLearn.

La forma esatta della chiamata Python/OCP potra riflettere il binding disponibile, ma non deve cambiare questa semantica.

## 16.6 Classificazione degli edge HLR derivati

La Phase 10 distingue quattro categorie geometriche HLR:

```text
SHARP
    <-> HLRBRep_Sharp

SMOOTH_G1
    <-> HLRBRep_Rg1Line

SEWN_CN
    <-> HLRBRep_RgNLine

OUTLINE
    <-> HLRBRep_OutLine
```

Per ogni categoria devono essere conservati separatamente:

```text
VISIBLE
HIDDEN
```

ottenendo esattamente otto gruppi logici:

```text
sharp_visible
sharp_hidden
smooth_visible
smooth_hidden
sewn_visible
sewn_hidden
outline_visible
outline_hidden
```

Le isoparametriche non costituiscono una nona categoria.

## 16.7 Estrazione 2D canonica

I risultati devono essere estratti tramite la semantica di:

```text
HLRBRep_HLRToShape

CompoundOfEdges(
    edge_type,
    visible,
    In3d = False,
)
```

In3d = False e parte del contratto Phase 10.

Il contratto delle coordinate riguarda gli edge 2D ottenuti dalla pipeline completa:

```text
TopoDS_Shape + ViewFrame
        |
        v
HLRBRep_Algo
        |
        v
Update() + Hide()
        |
        v
HLRBRep_HLRToShape
        |
        v
CompoundOfEdges(..., In3d=False)
        |
        v
coordinate 2D canoniche Phase 8
```

La geometria estratta con In3d=False deve gia coincidere numericamente con project_point_orthographic() della Phase 8, compreso il caso ViewFrame.origin non nullo.

Non deve essere applicato alcun post-HLR rebasing, offset, traslazione correttiva, cambio di origine, scaling o altra trasformazione geometrica agli otto gruppi estratti.

HLRAlgo_Projector.Project() standalone puo mostrare una semantica numerica differente e non costituisce pertanto il riferimento per il contratto delle coordinate finali HLR.

## 16.8 Modello dati del risultato

Tipi concettuali:

```text
HlrEdgeKind
    SHARP
    SMOOTH_G1
    SEWN_CN
    OUTLINE

HlrVisibility
    VISIBLE
    HIDDEN

ExactHlrResult
    view_frame
    sharp_visible
    sharp_hidden
    smooth_visible
    smooth_hidden
    sewn_visible
    sewn_hidden
    outline_visible
    outline_hidden
```

Ogni gruppo conserva il corrispondente risultato OCCT 2D derivato.
Un gruppo vuoto e un risultato valido e non costituisce failure.

view_frame lega inequivocabilmente ExactHlrResult alla vista che lo ha prodotto.

## 16.9 Semantica topologica degli edge HLR

Gli edge HLR sono geometria derivata dal calcolo di visibilita.

Non devono essere identificati automaticamente con gli edge topologici unici della Phase 9.

In particolare:

```text
un source CAD edge
    -> puo essere suddiviso in piu segmenti HLR
       visibili e/o nascosti

un OUTLINE HLR
    -> puo essere generato dalla geometria di una faccia
       senza corrispondere a un source CAD edge
```

La Phase 10 non inventa quindi persistent source_edge_id per i risultati HLR.
Un eventuale mapping di provenance piu ricco deve essere formalizzato separatamente prima di essere introdotto.

## 16.10 Nessun merging geometrico post-HLR

La Phase 10 conserva i risultati prodotti dal kernel per categoria e visibilita.

Non deve:

```text
merge coincident HLR edges
join collinear segments
remove overlapping lines
snap endpoints
split intersections for drawing purposes
```

Tali operazioni, se mai necessarie, appartengono a una fase successiva e richiedono una formalizzazione separata delle tolleranze.

## 16.11 Failure semantics

Sono failure espliciti della Phase 10:

```text
null/invalid TopoDS_Shape input
failure nella costruzione del projector
failure di HLRBRep_Algo.Update()
failure di HLRBRep_Algo.Hide()
failure nella estrazione dei risultati HLR
```

La Phase 10 non deve tentare automaticamente:

```text
B-Rep repair
BuildCurves3d
ShapeFix
meshing fallback
PolyAlgo fallback
```

Un compound HLR vuoto per una categoria e invece un risultato valido.

## 16.12 Confini della Phase 10

La Phase 10 non introduce:

```text
WireframeProjection as HLR input
HLRBRep_PolyAlgo
tessellation
mesh
sampling
polyline approximation
isoparametric curves
perspective projection
geometric merging
FIRST_ANGLE
THIRD_ANGLE
sheet layout
drawing scale
line weights
line styles
SVG
canvas
pixel coordinates
rendering
```

geometry/projection.py della Phase 8 deve restare kernel-independent.

## 16.13 Piano operativo congelato

```text
10.1 Architecture v2.0

10.2 HLR projector adapter
     - ViewFrame -> gp_Ax2
     - right/up/view_normal convention
     - orthographic HLRAlgo_Projector

10.3 exact HLR execution
     - HLRBRep_Algo
     - Add(shape, nbIso=0)
     - Projector
     - Update
     - Hide
     - explicit failures

10.4 result extraction
     - HLRBRep_HLRToShape
     - In3d=False
     - 4 kinds x 2 visibility states

10.5 ExactHlrResult

10.6 coordinate conformance + invariants
     - distinguish standalone projector coordinates from final HLR output
     - projector/frame orientation correspondence
     - Phase 8 coordinate correspondence of HLRToShape 2D output
     - nonzero ViewFrame.origin conformance
     - arbitrary ViewFrame conformance
     - no post-HLR rebasing
     - visible/hidden separation
     - category separation
     - no isoparametrics
     - no PolyAlgo
     - no WireframeProjection dependency
     - no geometric merging
     - arbitrary ViewFrame

10.7 audit + full regression + freeze
```

# 17. Interazione con i piani coordinati

Quando opportuno, un piano del `TeachingFrame` deve poter essere selezionato.

Il sistema deve poter eseguire operazioni quali:

- orientare la camera normalmente al piano;
- rendere il piano parallelo allo schermo;
- utilizzare il piano come riferimento della vista principale;
- verificare l'allineamento del modello;
- aiutare la rotazione attorno a un asse.

L'interfaccia deve evitare di richiedere agli studenti la conoscenza di:

- vettori;
- normali;
- matrici;
- coordinate numeriche.

Le operazioni matematiche devono essere tradotte in interazioni geometriche intuitive.

---

# 18. Distinzione tra piani del ModelFrame e TeachingFrame

Il sistema deve distinguere rigorosamente tra:

piani originali del file CAD

e

piani didattici dell'esercizio.

Concettualmente:

ModelFrame:

- XY\_M
- XZ\_M
- YZ\_M

TeachingFrame:

- XY\_T
- XZ\_T
- YZ\_T

Nella modalità destinata agli studenti devono essere normalmente visualizzati soltanto i riferimenti del `TeachingFrame`.

I riferimenti del `ModelFrame` possono essere resi disponibili in:

- modalità diagnostica;
- modalità sviluppo;
- modalità docente.

Gli assi nativi del file STEP non devono determinare automaticamente le viste.

---

# 19. ViewFrame

Ogni vista ortografica è definita mediante un oggetto:

`ViewFrame`

Un `ViewFrame` deve contenere almeno:

- origine;
- direzione di osservazione;
- asse orizzontale della vista;
- asse verticale della vista.

Le sei viste sono derivate dal `TeachingFrame`.
La relazione tra gli assi del `TeachingFrame` e la `view_direction` di ciascun `ViewFrame` deve essere definita esplicitamente nella Phase 7.
In particolare, per la vista FRONT la Phase 7 deve stabilire esplicitamente se la `view_direction` sia concorde o opposta a `Z_T`.
La Phase 5 non deve anticipare tale scelta.
`front_normal` e `view_direction` sono concetti distinti e non devono essere utilizzati come sinonimi.

Devono essere definite:

- FRONT;
- REAR;
- LEFT;
- RIGHT;
- TOP;
- BOTTOM.

Ogni vista deve essere generata attraverso lo stesso algoritmo generale.

Concettualmente:

`project(shape, ViewFrame) -> View2D`

Non devono esistere algoritmi geometrici separati e duplicati per ogni vista.

---

# 20. Proiezione matematica elementare

Prima dell'utilizzo dell'Hidden Line Removal, il sistema deve possedere una formulazione matematica esplicita della proiezione.

La trasformazione da coordinate 3D a coordinate 2D deve essere:

- deterministica;
- testabile;
- indipendente dalla camera grafica;
- documentata.

Il sistema deve poter proiettare:

- punti;
- direzioni;
- geometrie elementari;

sul piano definito dal `ViewFrame`.

Questa parte costituisce anche una base didattica per spiegare allo studente il processo di proiezione.

---

# 21. Hidden Line Removal

La determinazione della visibilità deve essere eseguita geometricamente attraverso OpenCascade.

Il sistema deve distinguere almeno:

- linee visibili;
- linee nascoste;
- contorni.

Il risultato OpenCascade non deve essere inviato direttamente:

- a SVG;
- a PDF;
- a DXF;
- a Three.js;
- alla GUI.

Deve prima essere convertito nella rappresentazione interna di OrthoLearn.

---

# 22. View2D

`View2D` costituisce una delle principali interfacce interne stabili del progetto.

Una `View2D` contiene concettualmente:

- nome della vista;
- `ViewFrame`;
- curve visibili;
- curve nascoste;
- contorni;
- eventuali geometrie di sezione;
- eventuali regioni di campitura;
- bounding box 2D;
- riferimenti alla geometria tridimensionale originaria.

Schema concettuale:

View2D

- name
- frame
- visible\_edges
- hidden\_edges
- outlines
- section\_edges
- hatch\_regions
- bounds
- source\_map

La `View2D` non deve dipendere:

- da SVG;
- da PDF;
- da DXF;
- dal browser;
- da FreeCAD.

---

# 23. Corrispondenza 3D → 2D

Quando tecnicamente possibile, il sistema deve preservare la relazione tra la geometria tridimensionale originale e la geometria proiettata.

Questa corrispondenza deve permettere in futuro operazioni didattiche quali:

- selezionare uno spigolo 3D e mostrarne le proiezioni;
- selezionare una linea 2D e identificare la geometria 3D di origine;
- evidenziare una faccia e mostrare la sua relazione con le viste;
- identificare perché un elemento risulta visibile;
- identificare perché un elemento risulta nascosto;
- seguire la trasformazione di una geometria durante l'apertura dei piani.

Questa funzionalità deve essere prevista nell'architettura fin dall'inizio.

Non deve essere ricostruita in futuro mediante approssimazioni grafiche.

---

# 24. Generazione delle sei viste

Le sei viste devono essere generate indipendentemente.

Il processo concettuale deve essere:

TeachingFrame\
→ sei ViewFrame\
→ sei proiezioni\
→ sei View2D

Le viste non devono essere generate copiando o trasformando graficamente una vista precedente.

Ogni vista deve derivare direttamente dal modello tridimensionale.

---

# 25. ProjectionSet

Le sei viste devono essere raccolte in un oggetto logico denominato:

`ProjectionSet`

Il `ProjectionSet` deve contenere almeno:

- metadati del modello;
- `ModelFrame`;
- `TeachingFrame`;
- orientamento della vista principale;
- FRONT;
- REAR;
- LEFT;
- RIGHT;
- TOP;
- BOTTOM;
- informazioni necessarie al layout;
- piani tridimensionali associati alle viste;
- eventuale mapping 3D → 2D.

Il `ProjectionSet` costituisce l'output principale del motore di proiezione.

---

# 26. Metodo del primo angolo

La generazione geometrica delle viste e la loro disposizione sul foglio costituiscono due problemi separati.

Il motore produce sei `View2D`.

Un modulo separato deve occuparsi del layout secondo il metodo del primo angolo.

Il modulo può essere denominato:

`first_angle`

Il layout non deve:

- modificare la geometria;
- ricalcolare la proiezione;
- cambiare la visibilità;
- modificare il `TeachingFrame`.

La futura introduzione del metodo del terzo angolo non deve richiedere modifiche al motore geometrico.

---

# 27. Allineamento tra viste

Il layout deve preservare le relazioni geometriche tra le viste.

Devono essere verificabili automaticamente relazioni quali:

- larghezza FRONT = larghezza TOP;
- altezza FRONT = altezza vista laterale;
- profondità TOP = larghezza della vista laterale.

Gli allineamenti devono essere determinati geometricamente.

Non devono dipendere da regolazioni manuali degli output grafici.

---

# 28. Sezioni

Le sezioni devono essere introdotte soltanto dopo la completa validazione delle sei viste ortografiche.

Una sezione deve essere definita attraverso un oggetto esplicito, concettualmente:

`SectionSpec`

che contenga almeno:

- piano di taglio;
- direzione di osservazione;
- tipo di sezione;
- eventuali informazioni aggiuntive.

Il processo deve poter comprendere:

1. definizione del piano di taglio;
2. determinazione della geometria intersecata;
3. costruzione della geometria risultante;
4. proiezione;
5. HLR;
6. individuazione delle superfici tagliate;
7. generazione dei contorni;
8. generazione delle campiture.

Il risultato deve essere espresso attraverso lo stesso sistema `View2D` utilizzato dalle viste normali.

Una sezione non deve diventare un secondo sistema grafico indipendente.

---

# 29. Campiture

Le campiture delle sezioni devono essere generate a partire da regioni geometriche esplicite.

L'exporter grafico può decidere come disegnare il pattern, ma non deve stabilire autonomamente quali aree siano sezionate.

La determinazione delle regioni sezionate appartiene al core geometrico.

---

# 30. Esportazione

I formati di output costituiscono adapter indipendenti.

Sono previsti almeno:

- SVG;
- PDF;
- DXF.

Concettualmente:

View2D → SVGExporter

View2D → PDFExporter

View2D → DXFExporter

Un exporter non può:

- modificare la geometria;
- ricalcolare la proiezione;
- modificare la visibilità;
- modificare il `TeachingFrame`;
- accedere direttamente al modello OpenCascade per correggere il risultato.

Gli exporter devono ricevere risultati già geometricamente validati.

---

# 31. Stili grafici

Lo stile grafico deve essere separato dalla geometria.

Devono poter essere configurati aspetti quali:

- spessore linee visibili;
- spessore linee nascoste;
- pattern tratteggiato;
- linee d'asse;
- linee CENTER;
- campiture;
- colori;
- scala.

Una modifica dello stile non deve alterare `View2D`.

---

# 32. Cubo o parallelepipedo delle proiezioni

Il sistema deve poter costruire una rappresentazione tridimensionale didattica contenente:

- modello 3D;
- sei piani di proiezione;
- relativa `View2D` su ciascun piano.

Questa rappresentazione deve derivare dal `ProjectionSet`.

I piani devono essere correttamente orientati rispetto al `TeachingFrame`.

Il cubo o parallelepipedo delle proiezioni non deve essere utilizzato per ricalcolare le viste.

È una rappresentazione didattica di risultati già calcolati.

---

# 33. Animazione di apertura

L'animazione viene costruita utilizzando il `ProjectionSet` già calcolato.

OpenCascade non deve ricalcolare continuamente le viste durante l'animazione.

Ogni `View2D` deve essere associata rigidamente al proprio piano tridimensionale.

L'animazione deve consistere principalmente in trasformazioni rigide:

- rotazioni;
- eventuali traslazioni.

Schema concettuale:

modello 3D\
→ sei piani di proiezione\
→ sei View2D sulle rispettive facce\
→ rotazione dei piani\
→ sviluppo secondo il primo angolo

Le geometrie 2D non devono deformarsi durante l'apertura.

---

# 34. Modalità didattica

OrthoLearn non deve essere soltanto un generatore automatico di tavole.

Il sistema deve poter supportare una sequenza didattica interattiva.

Esempio:

1. osserva il modello 3D;
2. confrontalo con l'assonometria fornita;
3. orienta il modello;
4. identifica un asse o una faccia;
5. attiva assi e piani coordinati;
6. individua la vista principale;
7. definisci la direzione verticale;
8. conferma il `TeachingFrame`;
9. osserva il piano frontale;
10. osserva la proiezione;
11. prova a prevedere le altre viste;
12. mostra progressivamente i risultati;
13. costruisci il cubo delle proiezioni;
14. apri i piani;
15. osserva il layout finale;
16. attiva o disattiva le linee nascoste;
17. seleziona elementi 2D e identifica elementi 3D;
18. introduci eventualmente un piano di sezione.

---

# 35. Modalità docente

Il docente deve poter preparare un esercizio definendo preventivamente:

- modello CAD;
- `TeachingFrame` corretto;
- vista principale;
- direzione UP;
- eventuale asse principale;
- eventuali piani di sezione;
- configurazione delle viste;
- risultato di riferimento.

Queste informazioni devono poter essere salvate separatamente dalla geometria originale.

Il file STEP non deve essere modificato per memorizzare la configurazione didattica.

---

# 36. Modalità guidata

In modalità guidata il sistema può conoscere preventivamente il `TeachingFrame` corretto.

Lo studente cerca di ricostruirlo.

Il software può quindi fornire feedback quali:

- orientamento corretto;
- asse corretto;
- piano corretto;
- vista principale corretta;
- orientamento ancora non corretto.

La logica di valutazione appartiene alla modalità didattica e non deve modificare il core geometrico.

---

# 37. Modalità esplorativa

In modalità esplorativa lo studente deve poter:

- orientare liberamente il modello;
- scegliere autonomamente la vista principale;
- costruire il proprio `TeachingFrame`;
- generare le viste;
- confrontare successivamente il proprio risultato con quello preparato dal docente.

Il sistema deve poter conservare separatamente:

- configurazione dello studente;
- configurazione di riferimento.

---

# 38. Frontend

Il futuro frontend deve essere browser-based.

La tecnologia tridimensionale prevista è Three.js o tecnologia equivalente.

Il frontend deve occuparsi principalmente di:

- interazione;
- visualizzazione;
- animazione;
- controlli didattici;
- presentazione delle viste.

Il frontend non deve contenere algoritmi necessari a correggere errori del core geometrico.

Il frontend riceve dati già validati dal backend/core.

---

# 39. Applicazione locale

Prima dell'introduzione di un server remoto, l'intero sistema deve poter funzionare sullo stesso PC.

Schema:

Browser\
→ servizio Python locale\
→ OrthoCore\
→ OpenCascade

Questa fase consente di sviluppare e verificare l'interfaccia web senza introdurre ancora:

- cloud;
- hosting;
- domini;
- amministrazione server;
- autenticazione;
- infrastruttura multiutente.

---

# 40. Server remoto

Il server non fa parte della prima fase di sviluppo.

In una fase successiva il core potrà essere esposto mediante API.

Schema:

PC/tablet studente\
→ browser\
→ rete\
→ server\
→ Python\
→ OrthoCore\
→ OpenCascade

Il client non deve conoscere:

- versione Python;
- versione OpenCascade;
- struttura interna del server;
- dipendenze native.

L'aggiornamento del backend non deve richiedere interventi sui dispositivi degli studenti, salvo modifiche incompatibili dell'interfaccia pubblica.

---

# 41. API futura

Quando verrà introdotto il server, l'interfaccia API deve essere separata dal core.

Concettualmente:

API request\
→ adapter\
→ OrthoCore\
→ ProjectionSet\
→ serializer\
→ API response

Il core non deve dipendere da:

- HTTP;
- FastAPI;
- JSON;
- autenticazione;
- sessioni utente.

Questi elementi appartengono allo strato applicativo.

---

# 42. Sicurezza del client

Gli utenti client non devono poter:

- modificare la versione Python;
- installare dipendenze nel backend;
- modificare OpenCascade;
- modificare file del core;
- intervenire sulla configurazione interna;
- eseguire codice Python arbitrario.

L'ambiente Python deve essere interamente controllato dal sistema.

---

# 43. Test

Ogni nuova funzionalità deve possedere test automatici.

Una fase è considerata completata soltanto quando:

1. supera i nuovi test;
2. continua a superare tutti i test precedenti;
3. produce risultati geometricamente verificabili;
4. non introduce regressioni.

Non è consentito modificare un vecchio test esclusivamente perché una nuova implementazione lo fa fallire.

Un test precedentemente approvato costituisce un vincolo di regressione.

---

# 44. Tipologie di test

La suite deve comprendere progressivamente:

## Test unitari

Per:

- vettori;
- trasformazioni;
- `TeachingFrame`;
- `ViewFrame`;
- coordinate;
- primitive geometriche.

## Test geometrici

Per:

- dimensioni;
- posizioni;
- proiezioni;
- visibilità;
- allineamenti.

## Test di regressione

Per confrontare i risultati con versioni precedentemente approvate.

## Test di integrazione

Per verificare l'intera pipeline:

STEP\
→ OCCT\
→ ProjectionSet\
→ export

## Test di compatibilità

Per verificare:

- nuove versioni Python;
- nuove versioni OCP;
- nuove versioni OCCT.

---

# 45. Test di indipendenza dal ModelFrame

Uno dei test fondamentali deve verificare che l'orientamento originale del file CAD non determini le viste finali.

Procedura:

1. utilizzare un modello STEP noto;
2. generare un `TeachingFrame`;
3. produrre le sei viste;
4. ruotare arbitrariamente il modello nello spazio;
5. costruire il `TeachingFrame` equivalente;
6. rigenerare le viste.

Le sei viste risultanti devono coincidere geometricamente entro la tolleranza definita.

Questo test garantisce l'indipendenza tra:

`ModelFrame`

e

`TeachingFrame`.

---

# 46. Test dei corpi di rivoluzione

La suite deve comprendere almeno:

- cilindro;
- cono;
- albero semplice;
- corpo perfettamente assialsimmetrico;
- corpo assialsimmetrico con foro radiale;
- corpo con cava;
- corpo con elemento che rompe la simmetria.

Devono essere verificati:

- individuazione dell'asse;
- corretta gestione delle rotazioni equivalenti;
- rotazione vincolata;
- comportamento delle viste;
- determinazione dell'orientamento angolare quando necessario.

---

# 47. Modelli STEP di riferimento

Il progetto deve possedere una collezione permanente di modelli STEP di test.

La suite deve comprendere progressivamente almeno:

- cubo;
- parallelepipedo;
- piastra;
- piastra con foro passante;
- piastra con foro cieco;
- pezzo a L;
- pezzo a gradini;
- cilindro;
- cono;
- albero;
- corpo di rivoluzione;
- corpo di rivoluzione con foro radiale;
- pezzo con piano inclinato;
- pezzo con smusso;
- pezzo con raccordo;
- componente con cavità interna.

Questi modelli costituiscono la suite geometrica di regressione.

---

# 48. Golden tests

Per alcuni modelli di riferimento devono essere conservati risultati geometrici approvati.

I golden tests non devono basarsi esclusivamente su confronto pixel-per-pixel.

Devono preferibilmente verificare:

- coordinate;
- bounding box;
- numero e tipo di curve;
- lunghezze;
- visibilità;
- orientamento;
- relazioni tra viste.

Gli screenshot possono essere utilizzati come controllo complementare.

---

# 49. FreeCAD come riferimento di validazione

FreeCAD TechDraw può essere utilizzato come riferimento indipendente.

Per modelli di test selezionati è possibile confrontare:

- viste;
- hidden lines;
- contorni;
- sezioni;
- disposizione first-angle.

FreeCAD non costituisce però la definizione matematica unica della correttezza.

Per geometrie semplici devono essere preferiti anche controlli analitici.

---

# 50. Regole per gli agenti di programmazione

Qualunque agente automatico che lavori sul repository deve rispettare le seguenti regole.

1. Non modificare l'architettura senza esplicita autorizzazione.
2. Non introdurre FreeCAD come dipendenza runtime.
3. Non accoppiare il core geometrico con GUI, server o frontend.
4. Non utilizzare gli assi originali STEP come riferimento didattico implicito.
5. Preservare la distinzione tra `ModelFrame` e `TeachingFrame`.
6. Non permettere agli exporter di modificare la geometria.
7. Non permettere al layout first-angle di modificare le proiezioni.
8. Non rimuovere test precedentemente approvati.
9. Non modificare test soltanto per far passare una nuova implementazione.
10. Non aggiungere dipendenze senza motivazione tecnica.
11. Non duplicare algoritmi per FRONT, TOP, LEFT, RIGHT, REAR e BOTTOM quando possono essere espressi mediante `ViewFrame`.
12. Preservare, quando tecnicamente possibile, la relazione tra geometria 3D e geometria 2D.
13. Eseguire l'intera suite di test dopo ogni modifica significativa.
14. Segnalare qualsiasi modifica che richieda una variazione di questo documento.
15. Non introdurre correzioni grafiche nel frontend per compensare errori geometrici del core.
16. Non cambiare automaticamente versione Python o dipendenze senza una migrazione verificata.
17. Non modificare permanentemente il modello CAD per stabilire l'orientamento didattico.
18. Non assumere che una faccia planare esista o sia sempre sufficiente a definire la vista principale.
19. Non confondere `front_normal` del riferimento geometrico didattico con `view_direction` di un `ViewFrame`; la loro relazione deve essere definita esclusivamente nella Phase 7.
20. Non dedurre mai implicitamente il segno di un asse del `TeachingFrame` dal verso restituito dal kernel geometrico; `axis_alignment` stabilisce il parallelismo, non il verso.
21. Mantenere distinti alignment e sense: `AxisAlignment` e `AngularAlignment` stabiliscono quale asse del `TeachingFrame` viene vincolato; `ReferenceSense` stabilisce il verso dell'asse positivo di destinazione rispetto al vettore geometrico sorgente. `UNRESOLVED` non deve essere risolto utilizzando implicitamente il verso del kernel.
22. Quando due assi del `TeachingFrame` sono determinati da riferimenti geometrici indipendenti, il terzo asse deve essere ricavato esclusivamente imponendo ortonormalita e destrorsita; non introdurre un terzo sense indipendente.
23. Utilizzare una base computazionale associata al `ModelFrame` per il completamento angolare soltanto quando `angular_state = UNDERDETERMINED_BY_SYMMETRY`; tale uso e esclusivamente numerico e non attribuisce significato didattico agli assi del `ModelFrame`. Non introdurre implicitamente un'ortonormalizzazione se la base disponibile non e gia ortonormale secondo il contratto previsto.
24. Un completamento canonico computazionale deve preservare `angular_state = UNDERDETERMINED_BY_SYMMETRY` e registrare separatamente la propria provenienza computazionale; non presentarlo come orientamento geometricamente determinato.
25. Nel completamento assialsimmetrico, applicare la selezione numericamente stabile del candidato mediante `orientation_tolerance` e tie-break `X_M < Y_M < Z_M`; se `axis_sense` e `UNRESOLVED`, arrestare la conversione senza utilizzare il verso del kernel.
26. Interpretare `axial_support_fraction` esclusivamente come quota relativa dell'evidenza superficiale assiale rilevata; non usarla come quota dell'area totale del modello, confidence o probabilita che un asse sia principale.
27. Mantenere `candidate_count` e `source_types` come statistiche descrittive; non usarle per il ranking e non introdurre pesi differenti per i tipi di superficie senza una futura modifica esplicita dell'architettura.
28. Costruire i ranking levels usando `AXIS_SUPPORT_FRACTION_TOLERANCE = 1e-9` e il `level_anchor` del livello corrente; non usare chaining transitivo dei pareggi e non introdurre tie-break semantici all'interno dello stesso livello.
29. Mantenere sempre `ranking geometrico != selezione dell'asse principale`; il ranking non autorizza confidence threshold, selezione automatica, modifica di `AxisAlignment` o `ReferenceSense`, ne costruzione automatica del `TeachingFrame`.
30. Far operare il ranking sui `CoaxialAxisCandidateGroup` senza costruire implicitamente un `representative_axis`; in particolare non utilizzare il primo `Axis3D` del gruppo come rappresentante.
31. Costruire `CoaxialRepresentativeAxis` da tutte le evidenze del gruppo mediante consenso geometrico pesato per `face_area`; non utilizzare implicitamente il primo `Axis3D` del gruppo.
32. Determinare la direzione non orientata mediante il tensore `M = (1/W) sum_i w_i (u_i u_i^T)` e rifiutare la costruzione se la direzione dominante non e numericamente unica secondo `lambda_1 - lambda_2 > AXIS_DIRECTION_TOLERANCE`.
33. Canonicalizzare il verso dell'autovettore dominante soltanto dopo la determinazione della retta non orientata; marcare tale verso come `COMPUTATIONAL_CANONICAL` e non propagarlo mai come `ReferenceSense`.
34. Determinare la posizione del rappresentante mediante i punti `q_i = p_i - (p_i dot u_i)u_i`, il consenso pesato `q_raw` e la proiezione `p_rep = q_raw - (q_raw dot d)d`; non usare arbitrariamente l'origine di un singolo candidato.
35. Validare il rappresentante contro ogni candidato mediante `axes_are_coincident` usando le tolleranze geometriche gia approvate; non ampliare automaticamente le tolleranze se la validazione fallisce.
36. Mantenere indipendenti ranking, costruzione del rappresentante e semantica didattica; un top-ranked `CoaxialRepresentativeAxis` resta un suggerimento da confermare e non autorizza selezione automatica, `AxisAlignment`, `ReferenceSense` o `TeachingFrame`.
37. Definire ogni `ViewFrame` mediante `origin`, `right`, `up` e `view_direction`, imponendo ortonormalita e `right × up = -view_direction`; trattare `view_normal = right × up = -view_direction` esclusivamente come quantita derivata.
38. Congelare FRONT come `right = +X_T`, `up = +Y_T`, `view_direction = -Z_T`, dove `view_direction` punta dall'osservatore verso l'oggetto.
39. Costruire le sei viste canoniche esclusivamente da `TeachingFrame.X_T`, `TeachingFrame.Y_T`, `TeachingFrame.Z_T` e `TeachingFrame.origin`, senza assi cartesiani globali hard-coded.
40. Usare `ViewFrame.origin = TeachingFrame.origin` per le viste canoniche e trattare tale origine esclusivamente come riferimento matematico, non come posizione della camera o piano fisico.
41. Trattare `x_view = R · right` e `y_view = R · up` come coordinate cartesiane geometriche con `+y_view` nella direzione `up`; mantenere le coordinate pixel/SVG/canvas fuori dal `ViewFrame`.
42. Se presente, definire `view_depth = R · view_direction` come coordinata crescente nella direzione di osservazione; non usarla in Phase 7 come distanza positiva dall'osservatore o criterio di visibilita.
43. Mantenere `ViewFrame` indipendente da FIRST_ANGLE, THIRD_ANGLE, posizione sul foglio e rendering; il layout first-angle appartiene alla successiva fase di layout prevista dall'architettura.
44. Fare operare `canonical_view_frame()` soltanto su un `TeachingFrame` gia risolto e un `ViewKind`; non dipendere dalla Phase 6 e non anticipare nella Phase 7 la proiezione operativa riservata alla Phase 8.
45. Fare operare la Phase 8 su `Point3D` e `ViewFrame` rappresentati nello stesso spazio cartesiano ambiente; non applicare implicitamente una trasformazione preventiva nel `TeachingFrame` e non introdurre doppie trasformazioni.
46. Ricordare che `(right, up, view_direction)` e una base ortonormale sinistrorsa perche `right × up = -view_direction`; non trattare `[right, up, view_direction]` come una rotazione propria in `SO(3)`.
47. Definire `view_coordinates()` esclusivamente mediante `R = P - O`, `x_view = R · right`, `y_view = R · up` e `view_depth = R · view_direction`.
48. Implementare `project_point_orthographic()` usando semanticamente `view_coordinates()` come sorgente canonica e scartando soltanto `view_depth`; non duplicare formule indipendenti e non introdurre prospettiva.
49. Mantenere le invarianti di origine, traslazione lungo right/up/view_direction, ricostruzione cartesiana e invarianza della proiezione lungo `view_direction`.
50. Richiedere invarianza delle coordinate di vista rispetto a qualsiasi moto rigido globale comune a punto e `ViewFrame`, includendo rotazione propria e traslazione.
51. Conservare l'unita di lunghezza dell'input e rispettare l'equivarianza rispetto a scaling uniforme positivo; non introdurre normalization, drawing scale, conversioni di unita o scaling grafico.
52. Ricevere un `ViewFrame` gia valido senza duplicare le invarianti della Phase 7; `view_coordinates()` e `project_point_orthographic()` non devono selezionare viste tramite `TeachingFrame` o `ViewKind`.
53. Mantenere la Phase 8 indipendente da OCP/OCCT, topologia CAD, Phase 6, visibilita/HLR, clipping, layout first-angle/third-angle e rendering grafico.
54. Enumerare vertici ed edge CAD usando identita topologica equivalente a TopoDS_Shape::IsSame: stesso TShape + stessa Location; Orientation differente non crea una nuova entita unica.
55. Trattare vertex_index e edge_index come identificatori esclusivamente locali; source_vertex e source_edge sono riferimenti OCCT runtime/transitori, non persistent ID o contratto di serializzazione.
56. Valutare vertici e curve nello stesso spazio cartesiano ambiente del ViewFrame, preservando le Location cumulative e applicandole esattamente una volta.
57. Non attribuire significato semantico alla TopAbs_Orientation incidentale dello edge unico; il futuro orientamento rispetto a wire o contorni usa una distinta nozione di incidence/coedge.
58. Preservare parameter_first e parameter_last del dominio geometrico sorgente senza normalizzazione, reparameterization o inversione automatica dovuta alla Orientation.
59. Implementare ProjectedCadEdge.point_at(u) delegando la proiezione del punto ambiente della curva a project_point_orthographic() della Phase 8.
60. Omettere gli edge per cui BRep_Tool.Degenerated(edge) e vero registrandone lo indice locale; mantenere gli edge non degeneri la cui proiezione collassa geometricamente.
61. Fallire esplicitamente per edge non degeneri con curva 3D mancante o non valutabile oppure dominio parametrico invalido o non finito; non invocare automaticamente BuildCurves3d o altre procedure di repair.
62. Non fondere edge topologicamente distinti anche se geometricamente coincidenti e non creare nuova topologia per intersezioni prodotte soltanto dalla proiezione 2D.
63. Legare ogni WireframeProjection al ViewFrame che lo ha prodotto e interpretarlo come insieme di tutti gli edge topologici proiettabili, non come risultato di visibilita.
64. Mantenere CAD wireframe projection e HLR come rami distinti entrambi derivati da TopoDS_Shape + ViewFrame; WireframeProjection non e input geometrico obbligatorio dello HLR.
65. Non introdurre nella Phase 9 sampling, tessellation, classificazione analitica 2D, visibility/HLR, clipping, first-angle/third-angle layout o coordinate grafiche.
66. Phase 10 riceve direttamente TopoDS_Shape + ViewFrame e resta un ramo indipendente dalla Phase 9; WireframeProjection non e input dello exact HLR.
67. Costruire il projector ortografico con origin=ViewFrame.origin, XDirection=right e Direction=view_normal=-view_direction; il risultante asse Y deve coincidere con up. La conformita delle coordinate deve essere verificata sul risultato HLRToShape della pipeline completa, non tramite HLRAlgo_Projector.Project() standalone.
68. Usare HLRBRep_Algo come kernel canonico della Phase 10; non sostituirlo implicitamente con HLRBRep_PolyAlgo o altri algoritmi mesh-based.
69. Aggiungere la shape allo HLR con nbIso=0; le curve isoparametriche sono escluse dal contratto Phase 10.
70. Preservare la sequenza logica Add -> Projector -> Update -> Hide e rendere espliciti i failure del kernel senza fallback automatici.
71. Estrarre i risultati attraverso HLRBRep_HLRToShape in 2D con In3d=False, mantenendo separati SHARP, SMOOTH_G1, SEWN_CN e OUTLINE.
72. Conservare separatamente VISIBLE e HIDDEN per ciascuna delle quattro categorie HLR, ottenendo otto gruppi logici distinti.
73. Trattare gli edge HLR come geometria derivata: non assegnare automaticamente la identita IsSame o gli indici topologici locali della Phase 9 ai segmenti HLR.
74. Non presumere una corrispondenza uno-a-uno tra source CAD edge e HLR edge; outline e split visibile/nascosto possono produrre geometria derivata differente.
75. Non eseguire geometric merging, removal di overlap, joining collineare, snapping o splitting grafico sui risultati HLR nella Phase 10.
76. Legare ogni ExactHlrResult al ViewFrame che lo ha prodotto; un gruppo HLR vuoto e valido e non costituisce failure.
77. Non eseguire automaticamente BuildCurves3d, ShapeFix, B-Rep repair, meshing fallback o PolyAlgo fallback in risposta a un failure exact HLR.
78. Mantenere la Phase 10 separata da first/third-angle layout, drawing scale, styling, SVG/canvas/pixel rendering e mantenere geometry/projection.py kernel-independent.
79. Non utilizzare HLRAlgo_Projector.Project() standalone come oracle delle coordinate finali prodotte dalla pipeline exact HLR.
80. Richiedere che gli edge estratti da HLRBRep_HLRToShape con CompoundOfEdges(..., In3d=False), dopo Update() e Hide(), coincidano numericamente con le coordinate canoniche prodotte da project_point_orthographic() della Phase 8, incluso ViewFrame.origin non nullo e ViewFrame arbitrario valido.
81. Non applicare agli otto gruppi HLR estratti alcun post-rebasing, offset, traslazione correttiva, scaling, snapping, merging o altra trasformazione geometrica.


---

# 51. Organizzazione logica prevista del progetto

La struttura potrà evolvere, ma concettualmente dovrà mantenere una separazione simile alla seguente:

OrthoLearn/\
│\
├── pyproject.toml\
├── ARCHITECTURE.md\
├── README.md\
│\
├── src/\
│   └── orthocore/\
│       │\
│       ├── io/\
│       │   └── step.py\
│       │\
│       ├── geometry/\
│       │   ├── model.py\
│       │   ├── model\_frame.py\
│       │   ├── teaching\_frame.py\
│       │   ├── orientation.py\
│       │   ├── axes.py\
│       │   ├── planes.py\
│       │   ├── symmetry.py\
│       │   ├── view\_frame.py\
│       │   ├── projection.py\
│       │   ├── hlr.py\
│       │   └── section.py\
│       │\
│       ├── drawing/\
│       │   ├── primitives.py\
│       │   ├── view\.py\
│       │   └── projection\_set.py\
│       │\
│       ├── layout/\
│       │   └── first\_angle.py\
│       │\
│       ├── export/\
│       │   ├── svg.py\
│       │   ├── pdf.py\
│       │   └── dxf.py\
│       │\
│       └── validation/\
│           └── geometry\_checks.py\
│\
├── tests/\
│\
├── fixtures/\
│\
└── frontend/

La struttura definitiva verrà stabilita progressivamente.

Questa sezione indica soltanto la separazione logica dei componenti.

---

# 52. Ordine di sviluppo

Lo sviluppo deve seguire una sequenza controllata.

## Phase 0 — Architettura

Definizione e approvazione di questo documento.

## Phase 1 — Ambiente Python e repository

Creazione dell'ambiente riproducibile.

## Phase 2 — Importazione STEP

Lettura e validazione della geometria B-Rep.

## Phase 3 — ModelFrame e trasformazioni

Formalizzazione del riferimento originale.

## Phase 4 — TeachingFrame

Definizione del riferimento didattico.

## Phase 5 — Orientamento assistito

Facce, assi, snapping, piani e costruzione canonica del `TeachingFrame` mediante `front_normal` e `up_reference`.

## Phase 6 — Riconoscimento geometrico degli assi

Supporto per corpi di rivoluzione.

## Phase 7 — ViewFrame

Definizione matematica delle viste e relazione esplicita tra `TeachingFrame` e `view_direction`.

## Phase 8 — Proiezione matematica elementare

Proiezione di punti e primitive.

## Phase 10 — Hidden Line Removal OpenCascade

Separazione tra visible, hidden e outline.

## Phase 11 — View2D

Definizione dell'interfaccia interna stabile.

## Phase 12 — Sei viste ortografiche

FRONT, REAR, LEFT, RIGHT, TOP, BOTTOM.

## Phase 13 — ProjectionSet

Aggregazione strutturata delle viste.

## Phase 14 — Layout first-angle

Disposizione europea.

## Phase 15 — Suite geometrica completa

Test e regressione.

## Phase 16 — SVG

Prima esportazione vettoriale.

## Phase 17 — Sezioni

Taglio, HLR, campiture.

## Phase 18 — PDF e DXF

Ulteriori adapter.

## Phase 19 — Cubo delle proiezioni

Rappresentazione 3D dei piani.

## Phase 20 — Animazione di apertura

Sviluppo didattico.

## Phase 21 — Frontend web locale

Interazione mediante browser sullo stesso PC.

## Phase 22 — Modalità didattica

Esercizi, guida e confronto.

## Phase 23 — Modalità docente

Preparazione degli esercizi.

## Phase 24 — Server remoto

Deployment centralizzato.

## Phase 25 — Multiutenza

Gestione simultanea degli studenti.

---

# 53. Principio di avanzamento

Nessuna fase è considerata completata semplicemente perché il risultato appare visivamente corretto.

Ogni fase deve possedere:

- obiettivo;
- test;
- criterio di accettazione;
- checkpoint.

Il processo deve essere:

implementazione\
→ test\
→ verifica\
→ approvazione\
→ congelamento\
→ fase successiva

Se una fase rivela un problema architetturale, il problema deve essere risolto prima di costruire ulteriori componenti sopra di essa.

---

# 54. Principio di stabilità delle interfacce

Le strutture fondamentali devono diventare progressivamente stabili.

In particolare:

- `ModelFrame`;
- `TeachingFrame`;
- `ViewFrame`;
- `View2D`;
- `ProjectionSet`.

Una volta approvate e utilizzate da più moduli, modifiche incompatibili devono essere considerate modifiche architetturali.

Gli adapter esterni devono dipendere da queste strutture.

Le strutture fondamentali non devono dipendere dagli adapter.

---

# 55. Principio didattico fondamentale

OrthoLearn non deve nascondere completamente il processo geometrico dietro un pulsante automatico.

Il sistema deve poter mostrare allo studente:

- come si orienta un modello;
- cosa rappresenta un asse;
- cosa rappresenta un piano coordinato;
- come viene scelta una vista principale;
- come nasce una proiezione ortogonale;
- perché una linea è visibile o nascosta;
- come le sei viste sono correlate;
- perché le viste si dispongono in un certo modo nel metodo del primo angolo;
- come una sezione deriva da un piano di taglio;
- come l'apertura del cubo delle proiezioni produce la tavola finale.

L'automazione deve supportare l'apprendimento e non sostituirlo.

---

# 56. Principio finale

Il core di OrthoLearn deve poter rispondere correttamente alla domanda:

“Quali sono le proiezioni ortografiche geometricamente corrette di questo modello rispetto a questo TeachingFrame?”

indipendentemente da:

- come il modello era orientato nel file originale;
- quale interfaccia viene utilizzata;
- quale computer usa lo studente;
- quale formato grafico viene richiesto;
- quale versione dell'interfaccia web è installata;
- se il sistema viene eseguito localmente o su un server remoto.

Tutto ciò che viene costruito sopra il core deve utilizzare questo risultato senza modificarne il significato geometrico.


## Phase 11 - Canonical View2D

### 11.1 Scopo

La Phase 11 introduce la rappresentazione canonica di una singola vista ortografica gia geometricamente risolta.

La Phase 11 non e una nuova fase di proiezione e non esegue Hidden Line Removal.

Riceve e compone esclusivamente risultati gia prodotti dalle due pipeline geometriche indipendenti:

```text
TopoDS_Shape + ViewFrame
        |
        +----> Phase 9 exact-parametric wireframe
        |             |
        |             v
        |      WireframeProjection
        |
        +----> Phase 10 exact HLR
                      |
                      v
                ExactHlrResult

WireframeProjection + ExactHlrResult
                |
                v
              View2D
```

WireframeProjection non e e non diventa input della Phase 10.
ExactHlrResult non e e non diventa input della Phase 9.

View2D e il primo punto in cui i due risultati possono essere associati alla stessa vista.

### 11.2 Sistema di coordinate

View2D vive interamente nel sistema 2D locale canonico del proprio ViewFrame.

Per ogni punto proiettato:

```text
x_view = (P - ViewFrame.origin) dot ViewFrame.right
y_view = (P - ViewFrame.origin) dot ViewFrame.up
```

Le coordinate exact-HLR estratte in Phase 10 con HLRBRep_HLRToShape e In3d=False sono gia conformi a questo sistema.

Phase 11 non applica:

```text
post-HLR rebasing
translation
rotation
scaling
snapping
normalization
```

alla geometria ricevuta.

### 11.3 ViewLineSet2D

La Phase 11 introduce un contenitore immutabile ViewLineSet2D con semantica:

```text
ViewLineSet2D
    kind       : HlrEdgeKind
    visibility : HlrVisibility
    shape      : TopoDS_Shape
```

ViewLineSet2D non crea, copia, modifica, unisce o divide gli edge HLR.

Il campo shape conserva il gruppo 2D derivato dalla Phase 10.

Una categoria HLR vuota resta valida e viene rappresentata dalla TopoDS_Shape nulla restituita dalla Phase 10.

Non vengono introdotte nuove categorie geometriche oltre a:

```text
SHARP
SMOOTH_G1
SEWN_CN
OUTLINE
```

e:

```text
VISIBLE
HIDDEN
```

### 11.4 Gli otto line set canonici

Una View2D contiene esattamente otto ViewLineSet2D nel seguente ordine deterministico:

```text
1. SHARP     / VISIBLE
2. SHARP     / HIDDEN
3. SMOOTH_G1 / VISIBLE
4. SMOOTH_G1 / HIDDEN
5. SEWN_CN   / VISIBLE
6. SEWN_CN   / HIDDEN
7. OUTLINE   / VISIBLE
8. OUTLINE   / HIDDEN
```

Nessuna categoria puo essere eliminata perche vuota.
Nessuna categoria puo comparire due volte.
Nessuna categoria aggiuntiva puo essere creata dalla Phase 11.

### 11.5 View2D

Il tipo canonico e immutabile e ha la seguente semantica:

```text
View2D
    view_frame : ViewFrame
    wireframe  : WireframeProjection
    line_sets  : tuple[ViewLineSet2D, ...]  # esattamente 8
```

View2D non contiene coordinate di pagina, posizione sul foglio, dimensioni del viewport o drawing scale.

View2D non duplica le identita topologiche Phase 9 negli edge HLR Phase 10.

In particolare:

```text
WireframeProjection edge
    -> conserva la source CAD identity Phase 9

ViewLineSet2D / HLR edge
    -> geometria derivata Phase 10
    -> nessuna assunzione source-edge 1:1
```

Le due semantiche restano contemporaneamente disponibili ma separate.

### 11.6 Composizione da risultati esistenti

La funzione logica di composizione e:

```text
compose_view2d(
    wireframe: WireframeProjection,
    hlr: ExactHlrResult,
) -> View2D
```

Deve essere verificato che:

```text
wireframe.view_frame == hlr.view_frame
```

secondo la semantica di uguaglianza del ViewFrame.

Non e richiesto che i due oggetti ViewFrame siano la stessa istanza Python.

Se i frame non coincidono semanticamente, la composizione fallisce esplicitamente con un errore dedicato.

La composizione:

```text
- non richiama Phase 9
- non richiama Phase 10
- non modifica alcuna shape
- non ricostruisce curve
- non effettua HLR
- non effettua tessellazione
```

### 11.7 Builder da CAD shape

La Phase 11 puo esporre anche la funzione di orchestrazione:

```text
build_view2d(
    shape: TopoDS_Shape,
    view_frame: ViewFrame,
) -> View2D
```

La sequenza e obbligatoriamente:

```text
wireframe = project_cad_wireframe(shape, view_frame)
hlr       = project_exact_hlr(shape, view_frame)
view      = compose_view2d(wireframe, hlr)
```

Le chiamate a Phase 9 e Phase 10 sono sibling branches sullo stesso shape e sullo stesso ViewFrame.

E vietato implementare:

```text
project_exact_hlr(wireframe, ...)
project_cad_wireframe(hlr, ...)
```

o qualsiasi dipendenza geometrica tra i due rami.

Se Phase 9 o Phase 10 falliscono, build_view2d fallisce esplicitamente.

Non sono consentiti:

```text
fallback mesh
PolyAlgo fallback
geometry repair
BuildCurves3d
ShapeFix
silent omission of failures
```

### 11.8 Identita e topologia

Phase 11 non crea una corrispondenza artificiale tra edge source CAD e edge derivati HLR.

Non vengono eseguiti:

```text
geometric matching
nearest-edge matching
endpoint matching
IsSame mapping tra HLR e source edge
intersection splitting
overlap removal
collinear joining
duplicate suppression geometrico
```

La topological identity della Phase 9 resta valida esclusivamente nel WireframeProjection.

### 11.9 Immutabilita e ownership

ViewLineSet2D e View2D sono contenitori immutabili.

Le TopoDS_Shape e i riferimenti CAD restano runtime objects e non vengono resi persistenti dalla Phase 11.

Phase 11 non definisce serializzazione, hashing persistente o identificatori globali.

### 11.10 Cosa NON appartiene alla Phase 11

Sono esplicitamente fuori scope:

```text
first-angle layout
third-angle layout
FRONT/TOP/RIGHT placement on sheet
view spacing
page coordinates
paper size
drawing scale
fit-to-page
clipping viewport
line thickness
line type / dash pattern
colors
SVG
canvas
pixels
raster rendering
PDF rendering
tessellation
polyline conversion
dimensioning
annotations
section views
hatching
animation
UI
```

Questi livelli possono consumare View2D in fasi successive ma non possono retroagire sulla sua geometria.

### 11.11 Invarianti Phase 11

I test Phase 11 devono verificare almeno:

```text
- exactly eight line sets
- deterministic line-set ordering
- exact HlrEdgeKind / HlrVisibility mapping
- empty HLR groups preserved
- semantic ViewFrame agreement required
- equal but non-identical ViewFrame instances accepted
- mismatched ViewFrame rejected explicitly
- no post-HLR geometry transformation
- no Phase 9 -> Phase 10 dependency
- no Phase 10 -> Phase 9 dependency
- build_view2d calls each geometric branch exactly once
- source wireframe identity preserved
- HLR/source identity not inferred
- arbitrary valid ViewFrame supported
- nonzero ViewFrame.origin supported
- no layout semantics
- no rendering semantics
```

### 11.12 Piano operativo

```text
11.1 Architecture v2.3
11.2 ViewLineSet2D
11.3 View2D composition
11.4 build_view2d orchestration
11.5 invariants
11.6 audit + full regression + freeze
```

### 11.13 Regole operative aggiuntive

82. Phase 11 deve comporre risultati Phase 9 e Phase 10 senza produrre nuova geometria.
83. WireframeProjection e ExactHlrResult devono continuare a derivare come sibling branches da TopoDS_Shape + ViewFrame.
84. WireframeProjection non deve mai diventare input dello exact HLR.
85. ExactHlrResult non deve mai diventare input della proiezione wireframe.
86. ViewLineSet2D deve usare esclusivamente HlrEdgeKind e HlrVisibility gia congelati dalla Phase 10.
87. View2D deve contenere esattamente otto line set nel canonical deterministic order definito dalla Phase 11.
88. Le categorie HLR vuote devono essere preservate e non eliminate.
89. compose_view2d deve richiedere uguaglianza semantica tra wireframe.view_frame e hlr.view_frame.
90. compose_view2d deve accettare ViewFrame distinti come istanze ma semanticamente uguali.
91. Un mismatch di ViewFrame deve produrre un errore esplicito e non un adattamento geometrico.
92. Phase 11 non deve applicare rebasing, translation, rotation, scaling, snapping o altre trasformazioni agli output HLR.
93. Phase 11 non deve inferire mapping 1:1 tra edge HLR derivati e source CAD edges.
94. build_view2d deve invocare Phase 9 e Phase 10 una sola volta ciascuna sullo stesso shape e sullo stesso ViewFrame.
95. Phase 11 deve restare indipendente da first-angle/third-angle layout, drawing scale, styling, tessellation e rendering.
96. Ogni fallimento proveniente da Phase 9 o Phase 10 deve restare esplicito; nessun fallback o repair e consentito.


## Phase 12 - First-Angle Logical Layout

### 12.1 Scopo

La Phase 12 introduce il primo livello di layout delle viste ortografiche.

Il suo input e costituito da sei View2D gia completamente costruite e geometricamente risolte.

La Phase 12 non proietta geometria CAD, non esegue HLR e non modifica le View2D.

La responsabilita della fase e esclusivamente associare ciascuna vista a una posizione logica relativa alla FRONT secondo il metodo del primo angolo.

```text
View2D x 6
    |
    v
Phase 12 logical first-angle layout
    |
    v
FirstAngleLayout2D
```

Il layout logico precede qualsiasi futura decisione relativa a:

```text
millimetri sul foglio
view spacing reale
drawing scale
paper size
margini
fit-to-page
viewport
rendering
```

### 12.2 Convenzione del piano di layout

Il piano logico di layout usa coordinate intere:

```text
column cresce verso destra
row    cresce verso alto
```

Queste coordinate non sono coordinate geometriche delle View2D e non sono coordinate fisiche del foglio.

Non hanno unita di misura.

Uno spostamento di uno slot non significa un millimetro, un pixel o una lunghezza CAD.

### 12.3 LayoutSlot2D

La Phase 12 introduce il tipo immutabile:

```text
LayoutSlot2D
    column : int
    row    : int
```

LayoutSlot2D identifica soltanto una posizione relativa discreta nel layout.

### 12.4 Relazioni first-angle canoniche

Con FRONT nello slot origine:

```text
FRONT  = LayoutSlot2D( 0,  0)
TOP    = LayoutSlot2D( 0, -1)
BOTTOM = LayoutSlot2D( 0, +1)
RIGHT  = LayoutSlot2D(-1,  0)
LEFT   = LayoutSlot2D(+1,  0)
```

Queste relazioni sono parte del contratto Phase 12 e non dipendono da dimensioni o forma del modello.

In particolare, nel first-angle:

```text
view from above  -> below FRONT
view from below  -> above FRONT
view from left   -> right of FRONT
view from right  -> left of FRONT
```

### 12.5 RearPlacement

Nel metodo del primo angolo la vista REAR puo essere collocata sul lato destro oppure sul lato sinistro del gruppo di viste.

La Phase 12 rappresenta questa scelta esplicitamente:

```text
RearPlacement
    LEFT
    RIGHT
```

La convenzione interna di default di OrthoLearn e:

```text
RearPlacement.RIGHT
```

Per tale configurazione:

```text
REAR = LayoutSlot2D(+2, 0)
```

Per:

```text
RearPlacement.LEFT
```

si usa:

```text
REAR = LayoutSlot2D(-2, 0)
```

RIGHT e LEFT in RearPlacement indicano il lato del layout rispetto alla FRONT e non una ViewKind.

La scelta del default RIGHT e una convenzione interna deterministica e non deve essere interpretata come unica disposizione first-angle consentita.

### 12.6 PlacedView2D

Una vista associata al layout e rappresentata da:

```text
PlacedView2D
    view_kind : ViewKind
    view      : View2D
    slot      : LayoutSlot2D
```

PlacedView2D e immutabile.

PlacedView2D non trasforma la View2D.

Lo slot e metadata di layout e non viene applicato alle coordinate geometriche contenute nella View2D.

In particolare non si esegue:

```text
translation delle TopoDS_Shape HLR
translation delle curve wireframe
rotation
scaling
rebasing
```

### 12.7 FirstAngleLayout2D

Il risultato canonico Phase 12 e:

```text
FirstAngleLayout2D
    rear_placement : RearPlacement
    placements     : tuple[PlacedView2D, ...]  # esattamente 6
```

Le sei ViewKind richieste sono esattamente:

```text
FRONT
TOP
BOTTOM
RIGHT
LEFT
REAR
```

Il tuple placements usa il seguente ordine deterministico:

```text
1. FRONT
2. TOP
3. BOTTOM
4. RIGHT
5. LEFT
6. REAR
```

L ordine del tuple non sostituisce la semantica dello slot.

### 12.8 Composizione del layout

La funzione logica e:

```text
compose_first_angle_layout(
    views: Mapping[ViewKind, View2D],
    rear_placement: RearPlacement = RearPlacement.RIGHT,
) -> FirstAngleLayout2D
```

La funzione richiede esattamente le sei ViewKind canoniche.

Sono errori espliciti:

```text
vista mancante
ViewKind aggiuntiva
chiave non ViewKind
valore non View2D
RearPlacement non valido
```

La Phase 12 non tenta di dedurre ViewKind dal contenuto geometrico o dal ViewFrame.

Il mapping ViewKind -> View2D e un input semantico esplicito.

### 12.9 Nessuna riclassificazione dei ViewFrame

Phase 12 non prova a riconoscere se una View2D sia FRONT, TOP, RIGHT o altro analizzando:

```text
view_direction
right
up
HLR geometry
wireframe geometry
bounding box
```

Il ruolo della vista e determinato esclusivamente dalla ViewKind con cui viene fornita.

La costruzione corretta delle sei ViewFrame canoniche resta responsabilita delle fasi geometriche/orchestrative precedenti o successive dedicate.

### 12.10 Relazioni di allineamento

Il layout logico conserva implicitamente le relazioni didattiche definite dai ViewFrame canonici Phase 7:

```text
FRONT <-> TOP/BOTTOM condividono la direzione orizzontale didattica X
FRONT <-> LEFT/RIGHT condividono la direzione verticale didattica Y
```

Phase 12 non aggiunge linee di proiezione e non verifica ancora distanze metriche di allineamento.

### 12.11 Nessuna trasformazione delle View2D

FirstAngleLayout2D conserva per identita gli oggetti View2D ricevuti.

La seguente relazione deve valere:

```text
placement.view is input_views[placement.view_kind]
```

Non vengono copiati o ricostruiti:

```text
WireframeProjection
ProjectedCadEdge
ProjectedCadVertex
TopoDS_Shape HLR
ViewLineSet2D
```

### 12.12 Cosa NON appartiene alla Phase 12

Sono esplicitamente fuori scope:

```text
calcolo dei bounding box 2D
larghezza fisica delle viste
altezza fisica delle viste
gap in mm
coordinate di pagina
paper size
paper orientation
margini
drawing scale
fit-to-page
centering sul foglio
viewport clipping
line weights
dash patterns
colors
SVG
canvas
PDF
raster
tessellation
polyline conversion
dimensioning
annotations
projection construction lines
section views
hatching
animation
UI
```

Queste funzionalita potranno consumare FirstAngleLayout2D in fasi successive.

### 12.13 Invarianti Phase 12

I test devono verificare almeno:

```text
- FRONT slot is (0, 0)
- TOP is below FRONT
- BOTTOM is above FRONT
- RIGHT is left of FRONT
- LEFT is right of FRONT
- REAR RIGHT is (+2, 0)
- REAR LEFT is (-2, 0)
- default rear placement is RIGHT
- exactly six canonical ViewKind entries required
- deterministic placement order
- missing view rejected
- extra view rejected
- View2D objects preserved by identity
- slots do not modify View2D geometry
- no ViewKind inference from ViewFrame
- no Phase 9 execution
- no Phase 10 execution
- no layout metric computation
- no drawing scale
- no rendering
```

### 12.14 Piano operativo

```text
12.1 Architecture v2.4
12.2 LayoutSlot2D + RearPlacement
12.3 PlacedView2D + FirstAngleLayout2D
12.4 compose_first_angle_layout
12.5 invariants
12.6 audit + full regression + freeze
```

### 12.15 Regole operative aggiuntive

97. Phase 12 deve implementare esclusivamente il layout logico first-angle e non un layout metrico di pagina.
98. Le coordinate LayoutSlot2D sono intere, adimensionali e distinte dalle coordinate geometriche View2D.
99. FRONT deve occupare sempre LayoutSlot2D(0, 0).
100. TOP deve occupare LayoutSlot2D(0, -1) e BOTTOM LayoutSlot2D(0, +1).
101. RIGHT deve occupare LayoutSlot2D(-1, 0) e LEFT LayoutSlot2D(+1, 0).
102. REAR deve essere configurabile esplicitamente a destra o sinistra mediante RearPlacement.
103. RearPlacement.RIGHT deve usare LayoutSlot2D(+2, 0) e costituisce il default deterministico OrthoLearn.
104. RearPlacement.LEFT deve usare LayoutSlot2D(-2, 0).
105. compose_first_angle_layout deve richiedere esattamente FRONT, TOP, BOTTOM, RIGHT, LEFT e REAR.
106. Phase 12 non deve inferire o riclassificare ViewKind analizzando ViewFrame o geometria.
107. PlacedView2D e FirstAngleLayout2D devono preservare per identita le View2D ricevute.
108. Lo slot di layout non deve essere applicato come trasformazione alla geometria View2D.
109. Phase 12 non deve chiamare project_cad_wireframe, project_exact_hlr o altre pipeline geometriche.
110. Phase 12 non deve calcolare bounding box, spacing metrico, drawing scale, pagina o viewport.
111. Phase 12 deve restare indipendente da styling, tessellazione, SVG, canvas, PDF e raster rendering.


## Phase 13 - Metric Sheet Layout

### 13.1 Scopo

La Phase 13 converte il layout logico first-angle della Phase 12 in un layout metrico su foglio.

L input principale e:

```text
FirstAngleLayout2D
```

La Phase 13 non ricostruisce le View2D e non modifica la geometria delle viste.

Produce esclusivamente metadata metrici necessari a collocare le sei viste su una tavola.

```text
FirstAngleLayout2D
        |
        +--> View2D bounds
        +--> model_unit_to_mm
        +--> DrawingScale
        +--> gap_mm
        +--> SheetSpec2D
        |
        v
MetricSheetLayout2D
```

### 13.2 Separazione fra coordinate

Devono restare distinti tre spazi:

```text
1. View2D coordinates
   - coordinate geometriche canoniche della vista
   - unita del modello

2. logical layout coordinates
   - LayoutSlot2D(column, row)
   - intere e adimensionali

3. sheet coordinates
   - coordinate metriche sul foglio
   - millimetri
```

Nessuna di queste tre rappresentazioni sostituisce semanticamente le altre.

### 13.3 Conversione delle unita

Phase 13 non assume implicitamente che una unita CAD equivalga a un millimetro.

La conversione e fornita esplicitamente:

```text
model_unit_to_mm : float
```

con contratto:

```text
finite
> 0
```

Per una lunghezza L espressa nelle coordinate View2D:

```text
L_real_mm = L * model_unit_to_mm
```

### 13.4 DrawingScale

La Phase 13 introduce:

```text
DrawingScale
    factor : float
```

con:

```text
finite
factor > 0
```

La semantica e:

```text
paper_length_mm
    = model_length
    * model_unit_to_mm
    * DrawingScale.factor
```

Esempi semantici:

```text
factor = 1.0   -> 1:1
factor = 0.5   -> 1:2
factor = 2.0   -> 2:1
```

Tutte le sei viste di una MetricSheetLayout2D usano obbligatoriamente lo stesso DrawingScale.

Sono vietati scale indipendenti per vista e scaling non uniforme X/Y.

### 13.5 ViewBounds2D

La Phase 13 introduce:

```text
ViewBounds2D
    xmin : float
    ymin : float
    xmax : float
    ymax : float
```

con:

```text
finite coordinates
xmin <= xmax
ymin <= ymax
```

I bounds sono espressi nelle coordinate canoniche View2D, prima della conversione in millimetri e prima della DrawingScale.

I bounds di una View2D derivano dalla unione della geometria dei suoi otto ViewLineSet2D.

Tutti i gruppi HLR non nulli partecipano alla determinazione dei bounds, indipendentemente da kind o visibility.

Le categorie HLR nulle vengono ignorate per il calcolo geometrico ma restano presenti nella View2D.

Se tutti gli otto gruppi sono nulli e non esiste quindi geometria HLR da delimitare, la determinazione dei bounds fallisce esplicitamente.

La Phase 13 non usa tessellazione, mesh o polilinee per calcolare i bounds.

Il calcolo deve utilizzare la geometria B-Rep/curva disponibile nel risultato HLR.

### 13.6 Bounds relativi alla origine della vista

I bounds non vengono ricentrati.

Per ogni View2D sono rilevanti le estensioni rispetto alla sua origine canonica (0,0):

```text
left_extent   = -xmin
right_extent  =  xmax
bottom_extent = -ymin
top_extent    =  ymax
```

quando tali quantità sono positive; operativamente gli algoritmi devono usare le effettive distanze dal riferimento zero senza assumere simmetria.

Il punto (0,0) resta il riferimento di allineamento della vista.

### 13.7 SheetPoint2D e SheetRect2D

Le coordinate metriche di foglio sono rappresentate da:

```text
SheetPoint2D
    x_mm : float
    y_mm : float

SheetRect2D
    xmin_mm : float
    ymin_mm : float
    xmax_mm : float
    ymax_mm : float
```

Tutti i valori sono finiti e in millimetri.

Il sistema di foglio usa:

```text
+x verso destra
+y verso alto
```

### 13.8 SheetMargins2D e SheetSpec2D

La Phase 13 introduce:

```text
SheetMargins2D
    left_mm   : float
    right_mm  : float
    top_mm    : float
    bottom_mm : float

SheetSpec2D
    width_mm  : float
    height_mm : float
    margins   : SheetMargins2D
```

Le dimensioni e i margini devono essere finiti.

```text
width_mm  > 0
height_mm > 0
margins >= 0
```

L area stampabile e:

```text
xmin = left_mm
xmax = width_mm - right_mm
ymin = bottom_mm
ymax = height_mm - top_mm
```

Deve avere larghezza e altezza strettamente positive.

Phase 13 usa dimensioni di foglio esplicite e non deduce automaticamente un formato A-series dal contenuto.

Preset A-series possono essere introdotti separatamente senza cambiare questa semantica core.

### 13.9 Gap metrico

La distanza minima richiesta tra bande logiche adiacenti e:

```text
gap_mm : float
```

con:

```text
finite
gap_mm >= 0
```

Il gap e misurato fra gli envelope metrici delle viste appartenenti a slot adiacenti.

Non e una distanza fra le origini delle viste.

### 13.10 Anchor metrici e preservazione degli allineamenti

La posizione di una vista sul foglio e definita dalla posizione metrica della sua origine View2D locale:

```text
anchor_mm = sheet position of View2D local (0,0)
```

La geometria locale non viene centrata indipendentemente nel proprio bounding box.

Questo preserva gli allineamenti didattici first-angle.

Per viste nella stessa colonna logica:

```text
same LayoutSlot2D.column
    -> same sheet anchor x
```

Per viste nella stessa riga logica:

```text
same LayoutSlot2D.row
    -> same sheet anchor y
```

In particolare:

```text
FRONT, TOP, BOTTOM
    -> stesso anchor x

FRONT, RIGHT, LEFT, REAR
    -> stesso anchor y
```

### 13.11 ColumnExtent e RowExtent

Per evitare sovrapposizioni mantenendo gli anchor allineati, Phase 13 aggrega le estensioni per colonna e riga logica.

Per ogni colonna occupata:

```text
column_left_extent
    = massimo spazio metrico richiesto a sinistra dello anchor

column_right_extent
    = massimo spazio metrico richiesto a destra dello anchor
```

Per ogni riga occupata:

```text
row_bottom_extent
    = massimo spazio metrico richiesto sotto lo anchor

row_top_extent
    = massimo spazio metrico richiesto sopra lo anchor
```

Gli extent vengono calcolati dopo model-unit conversion e DrawingScale.

### 13.12 Posizionamento relativo degli anchor

Lo anchor della colonna 0 e inizialmente:

```text
x_anchor[0] = 0
```

Per colonne positive consecutive:

```text
x_anchor[c+1]
    = x_anchor[c]
    + right_extent[c]
    + gap_mm
    + left_extent[c+1]
```

Per colonne negative consecutive:

```text
x_anchor[c-1]
    = x_anchor[c]
    - left_extent[c]
    - gap_mm
    - right_extent[c-1]
```

Analogamente:

```text
y_anchor[0] = 0
```

Per righe positive:

```text
y_anchor[r+1]
    = y_anchor[r]
    + top_extent[r]
    + gap_mm
    + bottom_extent[r+1]
```

Per righe negative:

```text
y_anchor[r-1]
    = y_anchor[r]
    - bottom_extent[r]
    - gap_mm
    - top_extent[r-1]
```

Il risultato garantisce almeno gap_mm fra le bande adiacenti senza distruggere gli allineamenti per origine.

### 13.13 MetricPlacedView2D

La posizione metrica di ogni vista e rappresentata da:

```text
MetricPlacedView2D
    logical_placement : PlacedView2D
    view_bounds       : ViewBounds2D
    anchor_mm         : SheetPoint2D
    sheet_bounds      : SheetRect2D
```

MetricPlacedView2D conserva per identita il PlacedView2D e quindi la View2D originale.

anchor_mm e sheet_bounds sono metadata.

Non vengono applicate trasformazioni alle TopoDS_Shape, al WireframeProjection o alle curve CAD.

### 13.14 Global centering nel printable area

Dopo aver costruito il layout relativo, Phase 13 calcola il bounding rectangle complessivo delle sei viste sul foglio.

Il gruppo completo viene quindi traslato come metadata affinche il suo bounding rectangle sia centrato nella printable area.

La traslazione globale modifica soltanto gli anchor_mm e i corrispondenti sheet_bounds.

Non modifica:

```text
View2D
ViewFrame
WireframeProjection
ViewLineSet2D
TopoDS_Shape
LayoutSlot2D
```

### 13.15 Explicit-scale layout

La funzione logica principale a scala esplicita e:

```text
layout_first_angle_on_sheet(
    layout: FirstAngleLayout2D,
    sheet: SheetSpec2D,
    drawing_scale: DrawingScale,
    model_unit_to_mm: float,
    gap_mm: float,
) -> MetricSheetLayout2D
```

La funzione:

```text
1. calcola ViewBounds2D
2. converte gli extent in mm
3. applica uniformemente DrawingScale
4. costruisce column/row extents
5. determina gli anchor relativi
6. centra globalmente nella printable area
7. verifica il fit
8. produce MetricSheetLayout2D
```

Se il layout non entra nella printable area alla scala richiesta, la funzione fallisce esplicitamente.

Non riduce automaticamente la scala.

Non clippa e non sovrappone le viste per forzare il fit.

### 13.16 MetricSheetLayout2D

Il risultato canonico e:

```text
MetricSheetLayout2D
    logical_layout   : FirstAngleLayout2D
    sheet            : SheetSpec2D
    drawing_scale    : DrawingScale
    model_unit_to_mm : float
    gap_mm           : float
    placements       : tuple[MetricPlacedView2D, ...]  # esattamente 6
```

L ordine dei placements conserva l ordine canonico Phase 12:

```text
FRONT
TOP
BOTTOM
RIGHT
LEFT
REAR
```

### 13.17 Fit automatico da scale candidate

La Phase 13 puo selezionare automaticamente la scala mediante:

```text
fit_first_angle_layout_to_sheet(
    layout: FirstAngleLayout2D,
    sheet: SheetSpec2D,
    candidate_scales: tuple[DrawingScale, ...],
    model_unit_to_mm: float,
    gap_mm: float,
) -> MetricSheetLayout2D
```

candidate_scales deve essere non vuoto.

La funzione seleziona la DrawingScale con factor numericamente maggiore fra quelle che consentono il fit completo.

L ordine fornito dal chiamante non modifica il risultato.

Duplicati semanticamente equivalenti non cambiano il risultato.

Se nessuna scala candidata consente il fit, il fallimento e esplicito.

Il core Phase 13 non hardcoda una lista ISO di scale preferite.

Una policy esterna puo fornire un set ISO-compatible senza cambiare il modello geometrico.

### 13.18 Unica scala per tutte le viste

La selezione automatica e globale.

E vietato:

```text
scale FRONT independently
scale TOP independently
scale REAR independently
non-uniform X/Y scaling
local fit per view
```

La stessa DrawingScale si applica alle sei viste.

### 13.19 Nessuna trasformazione della geometria

Phase 13 non applica la scala o la traslazione direttamente agli oggetti geometrici.

La relazione fra una coordinata locale della vista e la coordinata metrica finale e una trasformazione interpretativa:

```text
x_sheet_mm
    = anchor_mm.x
    + x_view * model_unit_to_mm * drawing_scale.factor

y_sheet_mm
    = anchor_mm.y
    + y_view * model_unit_to_mm * drawing_scale.factor
```

Questa formula appartiene alla semantica del layout.

Non autorizza la modifica della geometria B-Rep memorizzata nella View2D.

### 13.20 Cosa NON appartiene alla Phase 13

Sono fuori scope:

```text
hardcoded A4/A3/A2/A1/A0 presets
ISO preferred-scale policy
title block
border drawing
folding marks
grid references
line weights
dash patterns
colors
fonts
text
dimensions
annotations
construction lines
section hatching
SVG
canvas
PDF rendering
raster rendering
pixel coordinates
tessellation
polyline conversion
UI
animation
```

Phase 13 produce una rappresentazione metrica pre-rendering.

### 13.21 Invarianti Phase 13

I test devono verificare almeno:

```text
- ViewBounds2D derived without tessellation
- all non-null HLR groups contribute to bounds
- all-null HLR geometry rejected explicitly
- model_unit_to_mm finite and positive
- DrawingScale finite and positive
- one global DrawingScale for all six views
- printable area validity
- gap_mm finite and nonnegative
- FRONT/TOP/BOTTOM share anchor x
- FRONT/RIGHT/LEFT/REAR share anchor y
- minimum gap preserved
- RearPlacement.RIGHT and LEFT both supported
- View2D preserved by identity
- no geometry mutation
- explicit-scale non-fit rejected
- global centering in printable area
- candidate scale selection chooses largest fitting factor
- candidate order does not affect result
- no hardcoded scale policy
- no rendering
```

### 13.22 Piano operativo

```text
13.1 Architecture v2.5
13.2 ViewBounds2D + non-tessellated HLR bounds
13.3 DrawingScale + sheet metric primitives
13.4 explicit-scale metric placement
13.5 candidate-scale fit
13.6 invariants
13.7 audit + full regression + freeze
```

### 13.23 Regole operative aggiuntive

112. Phase 13 deve mantenere separati View2D coordinates, LayoutSlot2D coordinates e sheet coordinates in millimetri.
113. Phase 13 non deve assumere implicitamente che una unita modello equivalga a un millimetro.
114. model_unit_to_mm deve essere esplicito, finito e strettamente positivo.
115. DrawingScale deve essere uniforme per tutte le sei viste e avere factor finito e strettamente positivo.
116. ViewBounds2D deve derivare dalla geometria HLR 2D non nulla senza tessellazione o polyline conversion.
117. Una View2D senza alcuna geometria HLR delimitabile deve produrre un errore esplicito di bounds.
118. SheetSpec2D deve definire dimensioni e margini metrici espliciti con printable area strettamente positiva.
119. gap_mm deve essere finito e non negativo.
120. Lo anchor metrico di una vista deve rappresentare la posizione sul foglio della sua origine locale View2D (0,0).
121. Viste nella stessa colonna logica devono condividere lo stesso anchor x.
122. Viste nella stessa riga logica devono condividere lo stesso anchor y.
123. Il posizionamento metrico deve rispettare almeno gap_mm fra bande logiche adiacenti senza ricentrare individualmente le viste.
124. La traslazione di centering globale deve modificare soltanto metadata metrici e non la geometria View2D.
125. layout_first_angle_on_sheet deve fallire esplicitamente se la scala richiesta non entra nella printable area.
126. layout_first_angle_on_sheet non deve effettuare auto-scaling, clipping o overlap per forzare il fit.
127. fit_first_angle_layout_to_sheet deve scegliere il factor maggiore fra tutte le candidate scale che consentono il fit.
128. La selezione automatica della scala deve essere indipendente dall ordine delle candidate_scales.
129. Il core Phase 13 non deve hardcodare preset di foglio o una lista ISO di scale preferite.
130. MetricPlacedView2D e MetricSheetLayout2D devono preservare per identita gli oggetti logici e View2D ricevuti.
131. Phase 13 non deve applicare B-Rep transforms, scaling o translation direttamente alla geometria delle viste.
132. Phase 13 deve restare indipendente da styling, testo, dimensioning, SVG, canvas, PDF, raster e UI.


## Phase 14 - Exact Graphic Line Semantics

### 14.1 Scopo

La Phase 14 associa semantica grafica alla geometria HLR gia prodotta dalle fasi precedenti.

Input principale:

```text
MetricSheetLayout2D
DrawingStylePolicy
```

Output:

```text
StyledSheet2D
```

Phase 14 non produce un formato grafico finale.

```text
MetricSheetLayout2D
        |
        +--> exact ViewLineSet2D / HLR shapes
        +--> metric placement metadata
        |
DrawingStylePolicy
        |
        v
StyledSheet2D
        |
        v
future rendering backend
```

### 14.2 Sorgente geometrica

La geometria grafica della Phase 14 deriva esclusivamente dagli otto ViewLineSet2D HLR della View2D.

La WireframeProjection della Phase 9 resta conservata nella View2D ma non viene trasformata automaticamente in linee grafiche della tavola.

Questo evita di reintrodurre spigoli nascosti o geometria non classificata dopo HLR.

Phase 14 non esegue:

```text
project_cad_wireframe
project_exact_hlr
build_view2d
compose_first_angle_layout
layout_first_angle_on_sheet
```

### 14.3 Identita geometrica

Ogni insieme grafico conserva per identita il proprio ViewLineSet2D sorgente.

Di conseguenza conserva anche per identita la TopoDS_Shape HLR contenuta nel ViewLineSet2D.

Phase 14 non copia, ricostruisce, trasforma, unisce o sostituisce le shape HLR.

### 14.4 LineStyle2D

Lo stile elementare di una linea e:

```text
LineStyle2D
    width_mm       : float
    dash_pattern_mm: tuple[float, ...]
```

`width_mm` e espresso in millimetri fisici sul foglio.

Contratto:

```text
finite
width_mm > 0
```

`dash_pattern_mm` e anch esso espresso in millimetri fisici sul foglio.

La tupla vuota significa:

```text
continuous line
```

Una tupla non vuota descrive una sequenza alternata:

```text
ink, gap, ink, gap, ...
```

Contratto per dash_pattern_mm:

```text
tuple
even number of entries
all entries finite
all entries > 0
```

Esempi puramente semantici:

```text
()
    -> continua

(4.0, 2.0)
    -> tratto / spazio

(8.0, 2.0, 2.0, 2.0)
    -> tratto lungo / spazio / tratto corto / spazio
```

Phase 14 non hardcoda questi valori come standard.

### 14.5 Paper-space styling

Line width e dash pattern appartengono allo spazio metrico del foglio.

Non vengono moltiplicati per:

```text
model_unit_to_mm
DrawingScale.factor
```

Per esempio:

```text
LineStyle2D(width_mm=0.35, ...)
```

rappresenta sempre uno stroke fisico di 0.35 mm sul foglio indipendentemente dalla scala geometrica del disegno.

### 14.6 LineStyleRule

Una regola di stile associa una semantica HLR a uno stile:

```text
LineStyleRule
    kind       : HlrEdgeKind
    visibility : HlrVisibility
    style      : LineStyle2D
```

Non introduce nuove categorie geometriche.

La chiave semantica resta:

```text
(HlrEdgeKind, HlrVisibility)
```

### 14.7 DrawingStylePolicy

La policy completa e:

```text
DrawingStylePolicy
    rules : tuple[LineStyleRule, ...]
```

Deve contenere esattamente otto regole, una e una sola per ciascuna combinazione canonica Phase 11:

```text
SHARP / VISIBLE
SHARP / HIDDEN
SMOOTH_G1 / VISIBLE
SMOOTH_G1 / HIDDEN
SEWN_CN / VISIBLE
SEWN_CN / HIDDEN
OUTLINE / VISIBLE
OUTLINE / HIDDEN
```

L ordine canonico e lo stesso della Phase 11.

Sono vietati:

```text
missing semantic keys
duplicate semantic keys
extra semantic keys
implicit fallback style
```

### 14.8 Nessuna policy grafica hardcoded nel core

Il core non decide automaticamente che:

```text
visible == thick continuous
hidden == dashed
smooth == omitted
outline == thick
```

Queste sono decisioni della DrawingStylePolicy fornita dal chiamante.

Piu categorie possono legittimamente utilizzare lo stesso LineStyle2D.

Un futuro preset didattico o normativo puo costruire una DrawingStylePolicy senza cambiare il core.

### 14.9 StyledLineSet2D

Il risultato grafico elementare e:

```text
StyledLineSet2D
    source : ViewLineSet2D
    style  : LineStyle2D
```

`source` viene preservato per identita.

`style` e esattamente il LineStyle2D selezionato dalla DrawingStylePolicy.

Una shape HLR nulla resta rappresentata da uno StyledLineSet2D.

Phase 14 non elimina le categorie vuote.

### 14.10 StyledMetricPlacedView2D

Per ogni vista metrica:

```text
StyledMetricPlacedView2D
    metric_placement : MetricPlacedView2D
    line_sets        : tuple[StyledLineSet2D, ...]
```

`line_sets` contiene esattamente otto elementi nel canonical HLR order.

`metric_placement` viene preservato per identita.

Phase 14 non modifica:

```text
anchor_mm
sheet_bounds
view_bounds
logical_placement
View2D
ViewFrame
```

### 14.11 StyledSheet2D

Il risultato completo e:

```text
StyledSheet2D
    metric_layout : MetricSheetLayout2D
    style_policy  : DrawingStylePolicy
    placements    : tuple[StyledMetricPlacedView2D, ...]
```

`metric_layout` e `style_policy` sono preservati per identita.

`placements` contiene esattamente sei viste nello stesso ordine canonico:

```text
FRONT
TOP
BOTTOM
RIGHT
LEFT
REAR
```

### 14.12 style_metric_sheet

La funzione principale e:

```text
style_metric_sheet(
    metric_layout: MetricSheetLayout2D,
    style_policy: DrawingStylePolicy,
) -> StyledSheet2D
```

Per ogni MetricPlacedView2D:

```text
ViewLineSet2D
    -> lookup by (kind, visibility)
    -> exact LineStyle2D from policy
    -> StyledLineSet2D
```

La funzione non ricalcola geometria e non ricalcola il layout.

### 14.13 Nessun filtering implicito

Phase 14 non elimina automaticamente:

```text
hidden lines
smooth edges
sewn edges
outlines
empty HLR categories
```

Se una categoria non deve essere mostrata, tale decisione non viene rappresentata implicitamente attraverso la cancellazione della geometria.

Una futura policy di visibility/display puo essere introdotta esplicitamente in una fase separata.

### 14.14 Nessun merge grafico

Phase 14 non effettua:

```text
deduplication
curve merging
curve splitting
snapping
joining
intersection topology
overlap resolution
line precedence geometry rewriting
```

Le otto categorie HLR restano semanticamente separate.

### 14.15 Relazione geometria-lay­out-stile

Per un punto locale della curva HLR:

```text
x_sheet_mm
    = anchor_mm.x
    + x_view
    * model_unit_to_mm
    * drawing_scale.factor

y_sheet_mm
    = anchor_mm.y
    + y_view
    * model_unit_to_mm
    * drawing_scale.factor
```

Lo stile invece soddisfa:

```text
physical_width_mm = LineStyle2D.width_mm
physical_dash_mm  = LineStyle2D.dash_pattern_mm
```

senza ulteriore moltiplicazione per la drawing scale.

### 14.16 Nessuna trasformazione B-Rep

Phase 14 non applica la trasformazione di foglio direttamente alle TopoDS_Shape.

Le shape restano nelle coordinate canoniche View2D.

Anchor e scala rimangono metadata interpretativi fino al backend grafico.

### 14.17 Backend independence

Phase 14 non dipende da:

```text
SVG
HTML canvas
PDF
PostScript
raster images
pixels
GPU
Qt
FreeCAD GUI
browser
UI
```

StyledSheet2D e una rappresentazione vettoriale semantica pre-rendering.

### 14.18 Nessuna discretizzazione

Phase 14 non converte le curve HLR in:

```text
polylines
segments
meshes
tessellations
sampled point sequences
```

La geometria sorgente resta la B-Rep HLR esatta.

### 14.19 Fuori scope

Restano fuori dalla Phase 14:

```text
color policy
fills
fonts
text
dimensions
annotations
center lines
construction lines
section hatching
title block
border drawing
SVG path generation
PDF operators
canvas commands
rasterization
anti-aliasing
pixel coordinates
curve tessellation
UI
animation
```

### 14.20 Invarianti Phase 14

I test devono verificare almeno:

```text
- LineStyle2D finite positive width
- continuous style represented by empty dash tuple
- nonempty dash pattern has positive finite even-length entries
- exactly eight semantic policy rules
- no missing or duplicate HLR semantic keys
- canonical rule order
- exact policy style object preserved by identity
- exact ViewLineSet2D preserved by identity
- null HLR categories preserved
- exactly eight StyledLineSet2D per view
- exactly six StyledMetricPlacedView2D
- canonical six-view order preserved
- MetricPlacedView2D preserved by identity
- MetricSheetLayout2D preserved by identity
- DrawingStylePolicy preserved by identity
- paper-space style independent of DrawingScale
- no geometry mutation
- no Phase 9/10/11/12/13 recomputation
- no hardcoded drafting-style policy
- no tessellation
- no rendering backend dependency
```

### 14.21 Piano operativo

```text
14.1 Architecture v2.6
14.2 LineStyle2D + LineStyleRule
14.3 DrawingStylePolicy
14.4 StyledLineSet2D + StyledMetricPlacedView2D + StyledSheet2D
14.5 style_metric_sheet
14.6 invariants
14.7 audit + full regression + freeze
```

### 14.22 Regole operative aggiuntive

133. Phase 14 deve usare come geometria grafica esclusivamente gli otto ViewLineSet2D HLR gia presenti nella View2D.
134. Phase 14 non deve usare WireframeProjection come sorgente automatica delle linee grafiche della tavola.
135. LineStyle2D.width_mm deve essere finito, strettamente positivo ed espresso in millimetri fisici sul foglio.
136. LineStyle2D.dash_pattern_mm vuoto rappresenta una linea continua.
137. Un dash_pattern_mm non vuoto deve essere una tuple di lunghezza pari con valori finiti e strettamente positivi.
138. Line width e dash pattern non devono essere moltiplicati per model_unit_to_mm o DrawingScale.factor.
139. DrawingStylePolicy deve contenere esattamente le otto combinazioni canoniche HlrEdgeKind/HlrVisibility, ciascuna una sola volta.
140. DrawingStylePolicy non deve fornire fallback impliciti per chiavi semantiche mancanti.
141. Il core Phase 14 non deve hardcodare una specifica associazione normativa fra semantica HLR e stile grafico.
142. StyledLineSet2D deve preservare per identita il ViewLineSet2D sorgente e il LineStyle2D selezionato.
143. Le categorie HLR con TopoDS_Shape nulla devono restare presenti nello StyledLineSet2D output.
144. Ogni StyledMetricPlacedView2D deve contenere esattamente otto StyledLineSet2D nel canonical HLR order.
145. StyledMetricPlacedView2D deve preservare per identita il MetricPlacedView2D sorgente.
146. StyledSheet2D deve contenere esattamente sei placements nel canonical ViewKind order.
147. StyledSheet2D deve preservare per identita MetricSheetLayout2D e DrawingStylePolicy.
148. style_metric_sheet non deve ricalcolare projection, HLR, View2D, first-angle layout o metric sheet layout.
149. Phase 14 non deve eliminare, fondere, spezzare, deduplicare, snapparе o riclassificare la geometria HLR.
150. Phase 14 non deve applicare scaling, translation o altre B-Rep transforms alle TopoDS_Shape HLR.
151. Phase 14 non deve introdurre tessellazione, polyline conversion, mesh o sampling delle curve.
152. Phase 14 deve restare indipendente da SVG, canvas, PDF, raster, pixel coordinates e UI.
153. Color, text, dimensions, center lines, hatching e altri elementi annotativi restano fuori scope della Phase 14.


## Phase 15 - Exact Backend-Neutral Vector Curves

### 15.1 Scopo

La Phase 15 converte StyledSheet2D in una rappresentazione vettoriale esatta orientata al futuro rendering.

Input:

```text
StyledSheet2D
```

Output:

```text
VectorSheet2D
```

Phase 15 non produce ancora SVG, PDF, canvas commands o raster.

### 15.2 Sorgente geometrica

La sola sorgente geometrica sono le TopoDS_Shape HLR contenute negli StyledLineSet2D.

```text
StyledLineSet2D
    -> source : ViewLineSet2D
    -> source.shape : TopoDS_Shape HLR
```

WireframeProjection non viene usata come sorgente alternativa.

### 15.3 Enumerazione degli edge HLR

Per ogni StyledLineSet2D non nullo, Phase 15 enumera gli edge topologici contenuti nella source.shape.

L enumerazione e locale alla singola categoria HLR.

La stessa geometria presente in categorie diverse non viene deduplicata tra categorie.

L identita topologica segue la semantica equivalente a TopoDS_Shape::IsSame:

```text
same TShape
+ same Location
orientation ignored for uniqueness
```

L ordine di enumerazione deve essere deterministico per una stessa shape OCCT.

### 15.4 Edge nulli e categorie vuote

Uno StyledLineSet2D con source.shape nulla produce comunque un VectorLineSet2D vuoto.

La categoria HLR non viene eliminata.

Le otto categorie restano quindi sempre rappresentate.

### 15.5 Edge degenerati

Gli edge per cui BRep_Tool.Degenerated restituisce true non producono ExactVectorEdge2D.

Il loro indice topologico locale, 1-based, viene registrato esplicitamente in:

```text
VectorLineSet2D.degenerated_edge_indices
```

Phase 15 non tenta di riparare un edge degenerato.

### 15.6 Curve mancanti o non valutabili

Per un edge non degenerato, una curva geometrica mancante, un range parametrico non valido o una valutazione non finita costituiscono un errore esplicito.

Sono vietati fallback verso:

```text
polygonal representation
mesh
triangulation
vertex-only approximation
sampling repair
```

### 15.7 ExactVectorEdge2D

La rappresentazione elementare e:

```text
ExactVectorEdge2D
    source_edge       : TopoDS_Edge
    source_line_set   : StyledLineSet2D
    metric_placement  : MetricPlacedView2D
    first_parameter   : float
    last_parameter    : float
    unit_scale_mm     : float
```

`source_edge`, `source_line_set` e `metric_placement` sono preservati per identita.

Il dominio parametrico originale dell edge HLR viene conservato senza normalizzazione.

```text
first_parameter <= last_parameter
finite parameters
```

`unit_scale_mm` e:

```text
metric_layout.model_unit_to_mm
    * metric_layout.drawing_scale.factor
```

e deve essere finito e strettamente positivo.

### 15.8 Valutazione della curva sorgente

Sia C_e(u) il punto dell edge HLR nel sistema canonico View2D.

La valutazione deve applicare l eventuale cumulative TopLoc_Location esattamente una volta.

```text
C_e(u) = ambient HLR point
```

Non devono essere applicate ulteriori trasformazioni di ViewFrame o TeachingFrame.

### 15.9 Coordinate metriche di foglio

La funzione:

```text
evaluate_vector_edge_sheet_point(
    edge: ExactVectorEdge2D,
    parameter: float,
) -> SheetPoint2D
```

usa:

```text
x_sheet_mm
    = edge.metric_placement.anchor_mm.x_mm
    + C_e(parameter).X
    * edge.unit_scale_mm

y_sheet_mm
    = edge.metric_placement.anchor_mm.y_mm
    + C_e(parameter).Y
    * edge.unit_scale_mm
```

Il parametro deve appartenere al dominio chiuso dell edge.

Un parametro fuori dominio produce un errore esplicito.

### 15.10 Coordinate Z

La Phase 15 eredita dalla Phase 10 la semantica secondo cui la geometria HLR In3d=False e gia nelle coordinate canoniche di proiezione.

La coordinata grafica utilizza esclusivamente X e Y.

Phase 15 non riproietta il punto e non usa Z per ricalcolare X o Y.

### 15.11 Stile grafico

ExactVectorEdge2D non crea nuovi stili.

Lo stile resta accessibile tramite:

```text
edge.source_line_set.style
```

LineStyle2D viene preservato per identita e resta in paper-space millimetres.

### 15.12 VectorLineSet2D

```text
VectorLineSet2D
    source                    : StyledLineSet2D
    edges                     : tuple[ExactVectorEdge2D, ...]
    degenerated_edge_indices  : tuple[int, ...]
```

`source` viene preservato per identita.

Tutti gli ExactVectorEdge2D devono riferirsi allo stesso source StyledLineSet2D.

### 15.13 VectorPlacedView2D

```text
VectorPlacedView2D
    source    : StyledMetricPlacedView2D
    line_sets : tuple[VectorLineSet2D, ...]
```

Contiene esattamente otto VectorLineSet2D nel canonical HLR order.

`source` viene preservato per identita.

### 15.14 VectorSheet2D

```text
VectorSheet2D
    source     : StyledSheet2D
    placements : tuple[VectorPlacedView2D, ...]
```

Contiene esattamente sei placements nel canonical ViewKind order.

StyledSheet2D viene preservato per identita.

### 15.15 build_vector_sheet

La funzione principale e:

```text
build_vector_sheet(
    styled_sheet: StyledSheet2D
) -> VectorSheet2D
```

La funzione:

```text
1. visita le 6 StyledMetricPlacedView2D
2. visita gli 8 StyledLineSet2D di ciascuna vista
3. enumera gli edge HLR
4. omette e registra gli edge degenerati
5. conserva le curve non degenerate e il loro parameter range
6. costruisce VectorLineSet2D
7. costruisce VectorPlacedView2D
8. costruisce VectorSheet2D
```

### 15.16 Nessun ricalcolo delle fasi precedenti

build_vector_sheet non deve chiamare:

```text
project_cad_wireframe
project_exact_hlr
build_view2d
compose_first_angle_layout
layout_first_angle_on_sheet
fit_first_angle_layout_to_sheet
style_metric_sheet
```

### 15.17 Nessuna trasformazione della B-Rep

Phase 15 non applica:

```text
BRepBuilderAPI_Transform
gp_Trsf
translation
rotation
scale transform
```

alle TopoDS_Edge sorgente.

La trasformazione verso il foglio resta matematica durante la valutazione.

### 15.18 Nessuna discretizzazione

Phase 15 non converte le curve in:

```text
polylines
line segments
Bezier approximations
mesh
tessellation
sampled point sequences
```

Le curve HLR restano parametriche.

### 15.19 Nessun backend grafico

Phase 15 non dipende da:

```text
SVG
PDF
PostScript
HTML canvas
Qt painting
pixels
raster
GPU
browser
UI
```

### 15.20 Invarianti Phase 15

I test devono verificare almeno:

```text
- exactly six VectorPlacedView2D
- exactly eight VectorLineSet2D per view
- null HLR categories preserved
- HLR edge topology enumerated deterministically
- source edge identity preserved
- StyledLineSet2D identity preserved
- MetricPlacedView2D identity preserved
- StyledSheet2D identity preserved
- parameter domain preserved
- degenerated edges omitted and recorded
- nondegenerate missing curve fails explicitly
- cumulative location applied exactly once
- exact sheet-coordinate evaluation
- model_unit_to_mm and DrawingScale applied only to geometry coordinates
- LineStyle2D not rescaled
- no reprojection
- no previous pipeline recomputation
- no B-Rep transform
- no tessellation
- no rendering backend
```

### 15.21 Piano operativo

```text
15.1 Architecture v2.7
15.2 exact HLR edge enumeration
15.3 ExactVectorEdge2D + exact evaluation
15.4 VectorLineSet2D + VectorPlacedView2D + VectorSheet2D
15.5 build_vector_sheet
15.6 invariants
15.7 audit + full regression + freeze
```

### 15.22 Roadmap conclusiva del progetto

La roadmap complessiva viene fissata a venti fasi.

```text
Phase 15 - exact backend-neutral vector curves
Phase 16 - controlled rendering primitives / curve approximation
Phase 17 - vector export backends
Phase 18 - section views
Phase 19 - didactic cube unfolding animation
Phase 20 - end-to-end orchestration, portability and final hardening
```

La Phase 20 costituisce il freeze finale del progetto OrthoLearn previsto da questa architettura.

### 15.23 Regole operative aggiuntive

154. Phase 15 deve usare esclusivamente le TopoDS_Shape HLR contenute negli StyledLineSet2D come sorgente della geometria vettoriale.
155. Phase 15 deve preservare le otto categorie HLR anche quando la source.shape e nulla.
156. L enumerazione degli edge HLR deve usare identita topologica equivalente a IsSame e restare locale alla singola categoria.
157. Gli edge degenerati devono essere omessi dagli ExactVectorEdge2D e registrati mediante indice topologico locale 1-based.
158. Un edge HLR non degenerato senza curva geometrica o range parametrico valido deve produrre un errore esplicito.
159. ExactVectorEdge2D deve preservare per identita source_edge, StyledLineSet2D e MetricPlacedView2D.
160. ExactVectorEdge2D deve conservare il dominio parametrico originale senza normalizzazione.
161. unit_scale_mm deve essere il prodotto finito e positivo di model_unit_to_mm e DrawingScale.factor.
162. La cumulative TopLoc_Location della curva HLR deve essere applicata esattamente una volta durante la valutazione.
163. evaluate_vector_edge_sheet_point deve usare direttamente X e Y della geometria HLR canonica senza nuova proiezione.
164. evaluate_vector_edge_sheet_point deve rifiutare esplicitamente parametri fuori dal dominio chiuso dell edge.
165. LineStyle2D deve essere preservato per identita e non deve essere moltiplicato per unit_scale_mm.
166. VectorLineSet2D deve preservare per identita lo StyledLineSet2D sorgente.
167. VectorPlacedView2D deve contenere esattamente otto VectorLineSet2D nel canonical HLR order e preservare la StyledMetricPlacedView2D sorgente.
168. VectorSheet2D deve contenere esattamente sei placements nel canonical ViewKind order e preservare StyledSheet2D per identita.
169. build_vector_sheet non deve ricalcolare projection, HLR, View2D, first-angle layout, metric layout o styling.
170. Phase 15 non deve deduplicare edge appartenenti a categorie HLR differenti.
171. Phase 15 non deve applicare B-Rep transforms alle TopoDS_Edge HLR.
172. Phase 15 non deve introdurre tessellazione, polyline conversion, Bezier approximation, mesh o sampling.
173. Phase 15 deve restare indipendente da SVG, PDF, canvas, raster, pixel coordinates e UI.
174. La trasformazione in coordinate di foglio deve restare una valutazione matematica e non una modifica della geometria sorgente.
175. La roadmap conclusiva di OrthoLearn e fissata alla Phase 20, che costituisce il freeze finale del progetto.


## Phase 16 - Controlled Rendering Primitives

### 16.1 Scopo

La Phase 16 converte VectorSheet2D in primitive grafiche finite espresse direttamente in millimetri di foglio.

```text
VectorSheet2D
    + ApproximationPolicy2D
    -> RenderSheet2D
```

Questa e la prima e unica fase della pipeline geometrica corrente autorizzata a discretizzare le curve parametriche.

Phase 16 resta indipendente da qualunque backend grafico.

### 16.2 Spazi geometrici

L input ExactVectorEdge2D conserva la curva HLR esatta nel dominio parametrico originale.

L output della Phase 16 vive esclusivamente nello spazio metrico del foglio:

```text
SheetPoint2D
unit = mm
```

La geometria B-Rep sorgente non viene modificata.

### 16.3 ApproximationPolicy2D

```text
ApproximationPolicy2D
    linear_deflection_mm    : float
    angular_deflection_rad  : float
    max_points_per_edge     : int
```

`linear_deflection_mm` deve essere finito e strettamente positivo.

`angular_deflection_rad` deve essere finito, strettamente positivo e non superiore a pi.

`max_points_per_edge` deve essere un intero non booleano maggiore o uguale a 2.

Nessun valore standard viene hardcoded dal core.

La policy deve essere fornita esplicitamente dal chiamante.

### 16.4 Semantica della tolleranza lineare

La linear deflection e definita nello spazio fisico del foglio.

Per ogni ExactVectorEdge2D:

```text
linear_deflection_model
    = policy.linear_deflection_mm
    / edge.unit_scale_mm
```

Poiche la Phase 13 ammette solo una scala geometrica uniforme, questa conversione conserva la semantica della deflection in paper space.

LineStyle2D.width_mm e dash_pattern_mm non partecipano alla discretizzazione.

### 16.5 Algoritmo di discretizzazione

La selezione dei parametri deve essere eseguita sulla curva OCCT dell edge sorgente mediante un algoritmo di deflection tangenziale equivalente a GCPnts_TangentialDeflection.

L algoritmo usa:

```text
linear deflection = linear_deflection_model
angular deflection = angular_deflection_rad
parameter domain = [first_parameter, last_parameter]
```

La Phase 16 non definisce una discretizzazione diversa per SVG, PDF o altri backend.

### 16.6 Curve rettilinee

Un edge geometricamente rettilineo deve essere rappresentato con i due estremi del dominio parametrico.

Non devono essere introdotti punti intermedi non necessari su una retta.

### 16.7 Endpoint

Il primo e l ultimo parametro dell ExactVectorEdge2D devono comparire sempre nella rappresentazione discretizzata.

```text
vertices[0].parameter  == first_parameter
vertices[-1].parameter == last_parameter
```

Gli endpoint vengono valutati mediante evaluate_vector_edge_sheet_point.

### 16.8 PolylineVertex2D

```text
PolylineVertex2D
    parameter : float
    point     : SheetPoint2D
```

`parameter` deve essere finito.

`point` e gia espresso in millimetri di foglio.

### 16.9 RenderPolyline2D

```text
RenderPolyline2D
    source   : ExactVectorEdge2D
    vertices : tuple[PolylineVertex2D, ...]
```

`source` deve essere preservato per identita.

La polyline deve contenere almeno due vertici.

I parametri devono appartenere al dominio chiuso della source edge e devono essere strettamente crescenti.

Il primo e l ultimo parametro devono coincidere esattamente con gli estremi del dominio sorgente.

Ogni SheetPoint2D deve corrispondere alla valutazione della source edge allo stesso parametro.

### 16.10 Nessuna deduplicazione geometrica

Phase 16 non deve eliminare vertici perche geometricamente coincidenti se appartengono a parametri distinti.

Non deve inoltre fondere polilinee appartenenti a edge differenti.

Un ExactVectorEdge2D produce esattamente un RenderPolyline2D oppure un errore esplicito.

### 16.11 Limite di sicurezza

Se la discretizzazione richiede piu di max_points_per_edge punti, la Phase 16 deve fallire esplicitamente.

Sono vietati:

```text
- aumento automatico della tolleranza
- eliminazione silenziosa di punti
- semplificazione automatica della polyline
- fallback a una rappresentazione meno accurata
```

### 16.12 Errori di discretizzazione

Una curva che non puo essere discretizzata validamente deve produrre CurveApproximationError.

Non sono ammessi fallback verso mesh, triangolazione o algoritmi backend-specific.

### 16.13 RenderLineSet2D

```text
RenderLineSet2D
    source    : VectorLineSet2D
    polylines : tuple[RenderPolyline2D, ...]
```

`source` viene preservato per identita.

Il numero e l ordine delle polylines devono corrispondere agli ExactVectorEdge2D presenti in source.edges.

Una VectorLineSet2D vuota produce una RenderLineSet2D vuota.

Le categorie HLR vuote non vengono eliminate.

### 16.14 Stile

Phase 16 non crea, copia o scala LineStyle2D.

Lo stile continua a essere raggiungibile mediante la catena sorgente:

```text
RenderLineSet2D
 -> VectorLineSet2D
 -> StyledLineSet2D
 -> LineStyle2D
```

L identita dello stile viene quindi preservata.

### 16.15 RenderPlacedView2D

```text
RenderPlacedView2D
    source    : VectorPlacedView2D
    line_sets : tuple[RenderLineSet2D, ...]
```

Contiene esattamente otto line_sets nel canonical HLR order.

La source viene preservata per identita.

### 16.16 RenderSheet2D

```text
RenderSheet2D
    source        : VectorSheet2D
    policy        : ApproximationPolicy2D
    placements    : tuple[RenderPlacedView2D, ...]
```

Contiene esattamente sei placements nel canonical ViewKind order.

VectorSheet2D e ApproximationPolicy2D vengono preservati per identita.

### 16.17 approximate_vector_edge

```text
approximate_vector_edge(
    edge: ExactVectorEdge2D,
    policy: ApproximationPolicy2D,
) -> RenderPolyline2D
```

La funzione:

```text
1. valida edge e policy
2. calcola linear_deflection_model
3. determina i parametri di discretizzazione
4. garantisce inclusione degli endpoint
5. valida ordine e cardinalita
6. valuta ogni parametro con evaluate_vector_edge_sheet_point
7. costruisce RenderPolyline2D
```

### 16.18 build_render_sheet

```text
build_render_sheet(
    vector_sheet: VectorSheet2D,
    policy: ApproximationPolicy2D,
) -> RenderSheet2D
```

La funzione deve visitare esattamente:

```text
6 placements
8 HLR line sets per placement
ogni ExactVectorEdge2D una volta
```

Non deve eliminare categorie o edge.

### 16.19 Nessun ricalcolo delle fasi precedenti

Phase 16 non deve chiamare:

```text
project_cad_wireframe
project_exact_hlr
build_view2d
compose_first_angle_layout
layout_first_angle_on_sheet
fit_first_angle_layout_to_sheet
style_metric_sheet
build_vector_sheet
```

### 16.20 Nessuna modifica della B-Rep

Phase 16 puo leggere la curva sorgente per determinare i parametri di discretizzazione.

Non deve applicare:

```text
BRepBuilderAPI_Transform
gp_Trsf
translation
rotation
scale transform
```

alla B-Rep.

### 16.21 Nessuna mesh

La discretizzazione della Phase 16 riguarda esclusivamente curve 1D.

Restano vietati:

```text
BRepMesh
Poly_Triangulation
face triangulation
mesh extraction
```

### 16.22 Backend independence

Phase 16 non deve dipendere da:

```text
SVG
PDF
PostScript
HTML canvas
Qt painting
raster
pixels
GPU
browser
UI
```

Phase 17 dovra consumare RenderSheet2D senza modificare la discretizzazione.

### 16.23 Determinismo

A parita di:

```text
ExactVectorEdge2D
ApproximationPolicy2D
OCCT runtime
```

la sequenza ordinata dei parametri e dei punti deve essere deterministica.

### 16.24 Invarianti Phase 16

I test devono verificare almeno:

```text
- policy validation
- explicit paper-space linear deflection
- line edge represented by exactly two endpoints
- endpoints always preserved
- strictly increasing parameters
- all parameters inside source domain
- all points expressed as SheetPoint2D
- exact source-edge identity
- one RenderPolyline2D per ExactVectorEdge2D
- no cross-edge merge or deduplication
- explicit max_points_per_edge failure
- empty HLR categories preserved
- exactly eight RenderLineSet2D per view
- exactly six RenderPlacedView2D
- canonical HLR and ViewKind order
- style identity preserved and unscaled
- deterministic output
- no previous pipeline recomputation
- no B-Rep transform
- no mesh
- no exporter/backend dependency
```

### 16.25 Piano operativo

```text
16.1 Architecture v2.8
16.2 ApproximationPolicy2D + primitive types
16.3 approximate_vector_edge
16.4 RenderLineSet2D + RenderPlacedView2D + RenderSheet2D
16.5 build_render_sheet
16.6 invariants
16.7 audit + full regression + freeze
```

### 16.26 Regole operative aggiuntive

176. Phase 16 e il solo livello della pipeline corrente autorizzato a discretizzare le ExactVectorEdge2D.
177. ApproximationPolicy2D deve contenere linear_deflection_mm, angular_deflection_rad e max_points_per_edge espliciti.
178. linear_deflection_mm deve essere finito e strettamente positivo.
179. angular_deflection_rad deve essere finito, strettamente positivo e non superiore a pi.
180. max_points_per_edge deve essere un intero non booleano maggiore o uguale a 2.
181. Il core non deve hardcodare valori standard di ApproximationPolicy2D.
182. La linear deflection in unita modello deve essere linear_deflection_mm diviso ExactVectorEdge2D.unit_scale_mm.
183. LineStyle2D width_mm e dash_pattern_mm non devono influenzare la discretizzazione.
184. La selezione dei parametri deve usare un algoritmo OCCT di tangential deflection equivalente a GCPnts_TangentialDeflection.
185. Un edge rettilineo deve essere rappresentato mediante esattamente i due endpoint del dominio parametrico.
186. Il primo e l ultimo parametro di ogni RenderPolyline2D devono coincidere con first_parameter e last_parameter della source edge.
187. RenderPolyline2D deve preservare ExactVectorEdge2D per identita.
188. I parametri dei PolylineVertex2D devono essere finiti, appartenere al dominio sorgente ed essere strettamente crescenti.
189. Ogni PolylineVertex2D.point deve essere ottenuto mediante evaluate_vector_edge_sheet_point sullo stesso parametro.
190. Phase 16 non deve eliminare punti geometricamente coincidenti associati a parametri distinti.
191. Ogni ExactVectorEdge2D deve produrre esattamente un RenderPolyline2D oppure un errore esplicito.
192. Il superamento di max_points_per_edge deve produrre un errore esplicito senza rilassare automaticamente la tolleranza.
193. Una discretizzazione non valida deve produrre CurveApproximationError senza fallback mesh o backend-specific.
194. RenderLineSet2D deve preservare VectorLineSet2D per identita e mantenere ordine e cardinalita degli edge.
195. Le VectorLineSet2D vuote devono produrre RenderLineSet2D vuote senza eliminare la categoria HLR.
196. Phase 16 non deve creare, copiare o riscalare LineStyle2D.
197. RenderPlacedView2D deve contenere esattamente otto RenderLineSet2D nel canonical HLR order e preservare VectorPlacedView2D per identita.
198. RenderSheet2D deve contenere esattamente sei placements nel canonical ViewKind order e preservare VectorSheet2D e ApproximationPolicy2D per identita.
199. build_render_sheet non deve ricalcolare projection, HLR, View2D, first-angle layout, metric layout, styling o VectorSheet2D.
200. Phase 16 non deve applicare B-Rep transforms, creare mesh o dipendere da exporter SVG, PDF, canvas, raster o UI.


## Phase 17 - Deterministic Vector Export Backends

### 17.1 Scopo

Phase 17 serializza RenderSheet2D in formati vettoriali finali.

```text
RenderSheet2D + VectorExportPolicy2D
    -> SVG string
    -> PDF bytes
```

Gli exporter non sono autorizzati a modificare o ricostruire la geometria.

### 17.2 VectorExportPolicy2D

```text
VectorExportPolicy2D
    decimal_places : int
```

decimal_places deve essere un intero non booleano compreso tra 0 e 12.

La policy deve essere fornita esplicitamente.

### 17.3 Geometria sorgente

La sola geometria esportabile e quella contenuta nei RenderPolyline2D della RenderSheet2D.

Un exporter non deve accedere alle curve CAD, a ExactVectorEdge2D per rivalutarle o a TopoDS_Shape per produrre nuova geometria.

### 17.4 Ordine

La serializzazione segue esattamente:

```text
6 RenderPlacedView2D nel canonical ViewKind order
8 RenderLineSet2D per vista nel canonical HLR order
RenderPolyline2D nel loro ordine sorgente
PolylineVertex2D nel loro ordine sorgente
```

Nessuna categoria o polyline viene riordinata.

### 17.5 Stile

Lo stile di ogni RenderLineSet2D viene letto esclusivamente tramite la catena sorgente fino a LineStyle2D.

width_mm e dash_pattern_mm restano quantita fisiche di foglio.

Non vengono moltiplicate per DrawingScale.factor o model_unit_to_mm.

### 17.6 Monocromia

Poiche Phase 14 non introduce una semantica di colore, gli exporter Phase 17 sono monocromatici.

Le linee vengono emesse nere e senza fill.

Questa scelta non modifica LineStyle2D e non introduce una classificazione normativa degli edge.

### 17.7 SVG

```text
export_svg(
    sheet: RenderSheet2D,
    policy: VectorExportPolicy2D
) -> str
```

Il documento SVG usa:

```text
width  = SheetSpec2D.width_mm in mm
height = SheetSpec2D.height_mm in mm
viewBox = 0 0 width_mm height_mm
```

### 17.8 Coordinate SVG

Le coordinate interne OrthoLearn hanno asse Y positivo verso l alto.

SVG usa:

```text
x_svg = x_mm
y_svg = sheet_height_mm - y_mm
```

La trasformazione Y e una conversione di coordinate del backend, non una trasformazione della geometria sorgente.

### 17.9 Stile SVG

Poiche il viewBox numericamente coincide con i millimetri del foglio:

```text
stroke-width = width_mm
stroke-dasharray = dash_pattern_mm
```

Non e ammesso alcun fattore geometrico addizionale.

Una dash_pattern_mm vuota produce una linea continua.

### 17.10 Primitive SVG

Ogni RenderPolyline2D non vuota produce esattamente una primitive SVG polyline.

Gli exporter non devono unire polylines adiacenti o coincidenti.

### 17.11 PDF

```text
export_pdf(
    sheet: RenderSheet2D,
    policy: VectorExportPolicy2D
) -> bytes
```

Il PDF usa un MediaBox corrispondente esattamente alle dimensioni fisiche del foglio.

### 17.12 Conversione PDF

Il fattore fisico fisso e:

```text
MM_TO_PDF_POINT = 72 / 25.4
```

Tutte le coordinate geometriche di foglio vengono convertite da mm a PDF points una sola volta.

Il sistema PDF mantiene Y positivo verso l alto, quindi non viene applicato il flip SVG.

### 17.13 Stile PDF

width_mm e dash_pattern_mm vengono convertiti in PDF points esclusivamente mediante MM_TO_PDF_POINT.

Non vengono modificati in funzione della scala del disegno.

### 17.14 Primitive PDF

Ogni RenderPolyline2D produce esattamente un path PDF stroked.

Il path usa il primo vertice come move-to e tutti i successivi come line-to.

Non viene applicato fill.

### 17.15 Determinismo

SVG e PDF devono essere deterministici a parita di:

```text
RenderSheet2D
VectorExportPolicy2D
runtime Python
```

Gli output non devono contenere timestamp, UUID, random IDs o metadata variabili.

### 17.16 Precisione

La policy decimal_places controlla esclusivamente la serializzazione numerica.

Non modifica i valori contenuti in RenderSheet2D.

Non e una nuova tolleranza geometrica.

### 17.17 Nessun filtering

Phase 17 non sopprime hidden, smooth, sewn, outline o altre categorie.

Una categoria senza polylines semplicemente non produce stroke geometrici.

### 17.18 Nessun ricalcolo

Gli exporter non devono chiamare:

```text
project_cad_wireframe
project_exact_hlr
build_view2d
compose_first_angle_layout
layout_first_angle_on_sheet
style_metric_sheet
build_vector_sheet
approximate_vector_edge
build_render_sheet
```

### 17.19 Nessun file I/O nel core

export_svg restituisce str.

export_pdf restituisce bytes.

La scrittura su filesystem appartiene alla futura orchestrazione.

### 17.20 Dipendenze

Gli exporter devono essere implementabili con la Python standard library.

Non devono dipendere da browser, Qt, FreeCAD GUI, GPU o renderer esterni.

### 17.21 Piano operativo

```text
17.1 Architecture v3.0
17.2 VectorExportPolicy2D + deterministic formatter
17.3 SVG exporter
17.4 PDF exporter
17.5 export invariants
17.6 audit + full regression + freeze
```

### 17.22 Regole operative aggiuntive

201. Phase 17 deve usare esclusivamente RenderSheet2D come sorgente geometrica degli exporter.
202. VectorExportPolicy2D deve contenere decimal_places esplicito compreso tra 0 e 12.
203. La precisione di export deve influenzare solo la serializzazione numerica e non la geometria RenderSheet2D.
204. L export SVG deve usare le dimensioni fisiche di SheetSpec2D in millimetri e un viewBox numericamente coincidente.
205. L export SVG deve convertire y mediante sheet_height_mm meno y_mm e lasciare x invariata.
206. width_mm e dash_pattern_mm SVG devono restare in unita fisiche di foglio senza drawing-scale rescaling.
207. Ogni RenderPolyline2D deve produrre esattamente una polyline SVG senza merge o deduplicazione.
208. L export SVG deve essere monocromatico nero e senza fill senza modificare LineStyle2D.
209. L export PDF deve usare MM_TO_PDF_POINT uguale a 72 diviso 25.4 per dimensioni, coordinate, width e dash.
210. Le coordinate PDF non devono subire il flip Y usato da SVG.
211. Ogni RenderPolyline2D deve produrre esattamente un path PDF stroked senza merge o deduplicazione.
212. Gli exporter non devono filtrare categorie HLR in base a kind o visibility.
213. SVG e PDF devono essere deterministici e privi di timestamp, UUID e metadata variabili.
214. Gli exporter non devono rivalutare ExactVectorEdge2D o accedere alla B-Rep per produrre geometria.
215. Gli exporter non devono ricalcolare alcuna fase geometrica precedente.
216. export_svg deve restituire str ed export_pdf deve restituire bytes senza file I/O implicito.
217. Phase 17 non deve introdurre dipendenze da browser, Qt, FreeCAD GUI, GPU o renderer esterni.
218. Gli exporter devono preservare ordine di viste, categorie, polylines e vertices della RenderSheet2D.


## Phase 18 - Exact Full Section Views

### 18.1 Scopo

Phase 18 introduce una sezione completa ottenuta rimuovendo geometricamente la parte del modello posta tra osservatore e piano di sezione.

```text
TopoDS_Shape
ViewFrame
FullSectionSpec2D
    -> SectionView2D
```

Phase 18 e indipendente dagli exporter Phase 17.

### 18.2 FullSectionSpec2D

```text
FullSectionSpec2D
    section_depth : float
```

section_depth deve essere finito ed e espresso nelle unita del modello.

### 18.3 Piano di sezione

Sia:

```text
O = ViewFrame.origin
D = ViewFrame.view_direction
d = section_depth
```

Il punto del piano e:

```text
Q = O + d D
```

Il piano di sezione ha normale parallela a D.

Quindi il piano di sezione e parallelo al piano della proiezione ortografica.

### 18.4 Lato mantenuto

La coordinata di profondita resta quella della Phase 8:

```text
view_depth(P) = (P - O) dot D
```

Il materiale mantenuto nella sezione completa soddisfa:

```text
view_depth >= section_depth
```

La parte tra osservatore e piano viene rimossa.

### 18.5 Semispazio

Il semispazio viene costruito mediante una faccia planare e BRepPrimAPI_MakeHalfSpace.

Il reference point deve trovarsi strettamente sul lato mantenuto:

```text
Q_keep = Q + D
```

D e unitario, quindi Q_keep non appartiene al piano.

### 18.6 Clipping esatto

Il modello sezionato viene costruito mediante intersezione booleana esatta tra source_shape e retained_half_space.

Il risultato e:

```text
clipped_shape
```

La source_shape originale non viene modificata.

### 18.7 Contorno di sezione

Il contorno esatto sul piano viene calcolato indipendentemente mediante una Section operation tra source_shape e il piano.

Il risultato topologico consiste negli edge e negli eventuali vertici dell intersezione.

```text
section_shape
```

### 18.8 Errori

Un fallimento del half-space builder, della boolean Common o della Section operation deve produrre un errore esplicito.

Non sono ammessi fallback mesh o clipping grafico.

### 18.9 Proiezione della geometria sezionata

clipped_shape viene elaborata dalla pipeline esatta gia congelata:

```text
build_view2d(clipped_shape, ViewFrame)
```

Il risultato e una normale View2D con esattamente otto categorie HLR.

### 18.10 Proiezione del contorno di taglio

section_shape viene proiettata separatamente mediante la proiezione wireframe parametrica esatta della Phase 9.

```text
project_cad_wireframe(section_shape, ViewFrame)
```

Il contorno di taglio non viene trasformato in una nona categoria HLR.

### 18.11 SectionView2D

```text
SectionView2D
    source_shape    : TopoDS_Shape
    view_frame      : ViewFrame
    spec            : FullSectionSpec2D
    clipped_shape   : TopoDS_Shape
    section_shape   : TopoDS_Shape
    base_view       : View2D
    cut_contour     : WireframeProjection
```

source_shape, view_frame e spec vengono preservati per identita.

base_view deve riferirsi semanticamente allo stesso ViewFrame.

cut_contour deve riferirsi allo stesso ViewFrame.

### 18.12 Separazione HLR / cut contour

Il contorno di taglio e una semantica distinta dagli otto gruppi HLR.

Phase 18 non deve:

```text
- sostituire SHARP con cut contour
- deduplicare il cut contour contro HLR
- riclassificare edge HLR come section edge
```

Eventuali coincidenze geometriche restano rappresentazioni semanticamente separate.

### 18.13 Hidden-line semantics

La sezione usa l HLR esatto del clipped_shape.

Phase 18 non elimina automaticamente hidden lines.

Una futura display policy puo scegliere se mostrarle.

### 18.14 Source identity

La source_shape originale resta autoritativa.

clipped_shape e section_shape sono geometrie derivate.

Nessuna Location o Transform viene applicata permanentemente alla source_shape.

### 18.15 Nessuna tessellazione

Il clipping, il contorno di sezione e la loro proiezione restano esatti.

Phase 18 non usa BRepMesh, triangolazione o polyline approximation per costruire la sezione.

### 18.16 Tratteggio

Il tratteggio non viene falsificato come geometria HLR.

Phase 18 conserva il contorno esatto necessario alla futura generazione del tratteggio.

La generazione grafica del tratteggio viene mantenuta separata dalla topologia HLR e integrata nell orchestrazione conclusiva.

### 18.17 Campo di validita iniziale

La prima implementazione supporta una singola full section per volta e un singolo piano parallelo al piano di proiezione.

Non sono inclusi in Phase 18:

```text
offset sections
broken-out sections
half sections
aligned sections
stepped cutting planes
multiple simultaneous cutting planes
```

### 18.18 build_full_section_view

```text
build_full_section_view(
    source_shape: TopoDS_Shape,
    view_frame: ViewFrame,
    spec: FullSectionSpec2D
) -> SectionView2D
```

La funzione:

```text
1. costruisce il piano
2. costruisce retained_half_space
3. calcola clipped_shape
4. calcola section_shape
5. costruisce base_view
6. proietta exact cut_contour
7. costruisce SectionView2D
```

### 18.19 Determinismo

A parita di source_shape, ViewFrame, FullSectionSpec2D e runtime OCCT, la sezione deve essere deterministica.

### 18.20 Nessun exporter

Phase 18 non contiene SVG, PDF o filesystem logic.

L integrazione finale delle section views nel documento esportato appartiene alla orchestrazione conclusiva.

### 18.21 Piano operativo

```text
18.1 Architecture v3.0
18.2 FullSectionSpec2D + section plane
18.3 exact section intersection
18.4 retained half-space + exact clipping
18.5 SectionView2D + build_full_section_view
18.6 section invariants
18.7 audit + full regression + freeze
```

### 18.22 Regole operative aggiuntive

219. Phase 18 deve supportare inizialmente una singola full section mediante un solo piano parallelo al piano di proiezione.
220. FullSectionSpec2D deve contenere section_depth finito espresso nelle unita del modello.
221. Il punto del piano di sezione deve essere ViewFrame.origin piu section_depth moltiplicato per ViewFrame.view_direction.
222. La normale del piano di sezione deve essere parallela a ViewFrame.view_direction.
223. Il lato mantenuto deve corrispondere a view_depth maggiore o uguale a section_depth.
224. Il reference point del retained half-space deve trovarsi strettamente sul lato mantenuto e non sul piano.
225. Il clipping deve usare una operazione booleana esatta tra source_shape e retained half-space.
226. La source_shape originale non deve essere modificata dal clipping di sezione.
227. Il contorno di taglio deve essere calcolato mediante una operazione Section esatta tra source_shape e il piano.
228. Fallimenti di half-space, boolean Common o Section devono produrre errori espliciti senza fallback grafici.
229. Il clipped_shape deve essere elaborato mediante la pipeline View2D esatta gia congelata.
230. Il section_shape deve essere proiettato separatamente mediante la wireframe projection parametrica esatta.
231. SectionView2D deve preservare per identita source_shape, ViewFrame e FullSectionSpec2D.
232. SectionView2D deve contenere clipped_shape, section_shape, base_view e cut_contour come risultati derivati distinti.
233. Il cut_contour non deve essere introdotto come nona categoria HLR.
234. Phase 18 non deve deduplicare o riclassificare il cut_contour rispetto agli edge HLR del clipped_shape.
235. Phase 18 non deve sopprimere automaticamente hidden lines della sezione.
236. Phase 18 non deve applicare trasformazioni permanenti alla source_shape.
237. Clipping, section intersection e cut-contour projection devono restare privi di tessellazione e mesh.
238. Il tratteggio non deve essere rappresentato come falsa geometria HLR.
239. Offset, broken-out, half, aligned e stepped sections restano fuori dalla prima implementazione Phase 18.
240. build_full_section_view deve costruire esattamente una clipped shape, una section shape, una base View2D e un cut contour.
241. Phase 18 deve restare indipendente dagli exporter SVG/PDF e dal filesystem.
242. A parita di input e runtime OCCT la costruzione della full section deve essere deterministica.


## Phase 19 - Didactic First-Angle Cube Unfolding

### 19.1 Scopo

Phase 19 rappresenta in modo matematico e backend-neutral il cubo didattico dei piani di proiezione ortogonale nel primo diedro.

Non anima il modello CAD e non modifica la geometria del pezzo.

```text
six ViewFrame
+ RearPlacement
+ CubeAnimationSpec
+ progress
    -> CubeAnimationFrame
```

### 19.2 Natura del cubo

Il cubo rappresenta i piani di proiezione del primo diedro.

Poiche nel primo diedro l oggetto si trova tra osservatore e piano di proiezione, il piano associato a una vista si trova dalla parte opposta rispetto all osservatore.

Pertanto, per ogni ViewFrame:

```text
closed_face_center
    = cube_center
    + half_extent * view_direction
```

Non deve essere usato view_normal per determinare la posizione chiusa del piano.

### 19.3 CubeAnimationSpec

```text
CubeAnimationSpec
    center      : tuple[float, float, float]
    half_extent : float
```

center deve contenere tre valori finiti.

half_extent deve essere finito e strettamente positivo.

La lunghezza del lato del cubo e:

```text
side_length = 2 * half_extent
```

### 19.4 ViewFrame richiesti

La costruzione riceve esattamente sei ViewFrame associati a:

```text
FRONT
TOP
BOTTOM
RIGHT
LEFT
REAR
```

L ordine canonico della Phase 12 viene preservato.

### 19.5 CubeFacePose3D

```text
CubeFacePose3D
    view_kind
    center
    right
    up
    normal
```

center, right, up e normal sono rappresentazioni numeriche backend-neutral.

Per ogni pose:

```text
right dot up = 0
right dot normal = 0
up dot normal = 0
|right| = |up| = |normal| = 1
right cross up = normal
```

### 19.6 Orientamento iniziale

Nel frame chiuso progress=0:

```text
center_k = cube_center + half_extent * view_direction_k
right_k  = ViewFrame.right
up_k     = ViewFrame.up
normal_k = ViewFrame.view_normal
```

### 19.7 FRONT root

FRONT e il root fisso dell unfolding.

La pose FRONT non cambia per nessun valore di progress.

### 19.8 Gerarchia delle cerniere

Le quattro viste adiacenti sono figlie dirette di FRONT:

```text
TOP    -> FRONT
BOTTOM -> FRONT
RIGHT  -> FRONT
LEFT   -> FRONT
```

REAR usa una cerniera di secondo livello.

Se RearPlacement colloca REAR a destra del layout:

```text
REAR -> LEFT -> FRONT
```

Se RearPlacement colloca REAR a sinistra:

```text
REAR -> RIGHT -> FRONT
```

### 19.9 Moto

L unfolding deve essere ottenuto mediante rotazioni rigide attorno alle cerniere condivise.

Non e ammessa interpolazione lineare delle pose 3D.

Per progress t:

```text
0 <= t <= 1
```

ogni rotazione di apertura usa un angolo firmato pari a t moltiplicato per il quarto di giro richiesto.

### 19.10 Composizione gerarchica

La trasformazione di REAR deve essere composta con la trasformazione gia applicata al suo parent.

La cerniera di REAR deve quindi muoversi insieme al parent.

### 19.11 Stato completamente aperto

A progress=1 tutti i piani sono complanari al piano FRONT.

Sia:

```text
F = closed FRONT center
S = side_length
R = FRONT.right
U = FRONT.up
```

Per lo slot logico Phase 12 `(column,row)`:

```text
target_center
    = F
    + column * S * R
    + row    * S * U
```

Pertanto lo stato completamente aperto coincide geometricamente con il layout logico di primo diedro.

### 19.12 Orientamento completamente aperto

A progress=1 ogni piano deve avere orientamento compatibile con il piano FRONT:

```text
right  = FRONT.right
up     = FRONT.up
normal = FRONT.view_normal
```

entro la tolleranza numerica prevista per le rotazioni.

### 19.13 CubeAnimationFrame

```text
CubeAnimationFrame
    progress : float
    poses    : tuple[CubeFacePose3D, ...]
```

poses contiene esattamente sei elementi nel canonical ViewKind order.

### 19.14 Progress

progress deve essere finito e appartenere all intervallo chiuso [0,1].

Valori esterni non vengono clampati ma rifiutati.

### 19.15 build_cube_unfolding_frame

```text
build_cube_unfolding_frame(
    view_frames,
    rear_placement,
    spec,
    progress
) -> CubeAnimationFrame
```

La funzione non deve dipendere dal modello CAD.

### 19.16 Sequenza

```text
build_cube_unfolding_sequence(
    view_frames,
    rear_placement,
    spec,
    frame_count
) -> tuple[CubeAnimationFrame, ...]
```

frame_count deve essere un intero non booleano maggiore o uguale a 2.

La sequenza usa:

```text
t_i = i / (frame_count - 1)
```

e include esattamente progress=0 e progress=1.

### 19.17 Nessun timing implicito

Phase 19 non definisce FPS, durata, easing temporale o clock.

Questi aspetti appartengono al renderer o alla UI.

### 19.18 Backend neutrality

Phase 19 non contiene canvas, browser, Qt, OpenGL, GPU, SVG animation, video o raster logic.

### 19.19 Nessuna geometria CAD

Phase 19 non riceve TopoDS_Shape e non chiama HLR, BRep, tessellazione o proiezione CAD.

### 19.20 Determinismo

A parita di ViewFrame, RearPlacement, CubeAnimationSpec e progress il frame deve essere deterministico.

### 19.21 Piano operativo

```text
19.1 Architecture v4.0
19.2 CubeAnimationSpec + CubeFacePose3D
19.3 closed cube geometry + hinge graph
19.4 rigid unfolding frame
19.5 animation sequence
19.6 invariants
19.7 audit + full regression + freeze
```

### 19.22 Regole operative aggiuntive

243. Phase 19 deve rappresentare i piani di proiezione del primo diedro e non le facce fisiche visibili del pezzo.
244. La posizione chiusa di ogni piano deve essere cube_center piu half_extent moltiplicato per view_direction.
245. CubeAnimationSpec deve contenere center finito a tre componenti e half_extent finito strettamente positivo.
246. side_length deve essere esattamente due volte half_extent.
247. Phase 19 deve ricevere esattamente i sei ViewFrame canonici FRONT TOP BOTTOM RIGHT LEFT REAR.
248. CubeFacePose3D deve contenere view_kind center right up e normal.
249. Ogni CubeFacePose3D deve mantenere una base ortonormale destrorsa.
250. FRONT deve essere il root immobile dell unfolding per ogni progress.
251. TOP BOTTOM RIGHT e LEFT devono essere figli diretti di FRONT.
252. REAR deve essere figlio di LEFT quando RearPlacement lo colloca a destra del layout.
253. REAR deve essere figlio di RIGHT quando RearPlacement lo colloca a sinistra del layout.
254. L unfolding deve usare rotazioni rigide attorno alle cerniere condivise e non interpolazione lineare delle pose.
255. La trasformazione di REAR deve essere composta con quella del parent mobile.
256. progress deve essere finito e appartenere a [0,1] senza clamping implicito.
257. A progress zero le pose devono coincidere con la geometria chiusa del cubo di proiezione.
258. A progress uno tutti i piani devono essere complanari al piano FRONT.
259. A progress uno i centri devono coincidere con gli slot Phase 12 moltiplicati per side_length.
260. A progress uno right up e normal di tutte le pose devono essere compatibili con FRONT.
261. CubeAnimationFrame deve contenere esattamente sei pose nel canonical ViewKind order.
262. build_cube_unfolding_sequence deve richiedere frame_count intero non booleano almeno pari a due.
263. La sequenza deve usare progress uniforme i diviso frame_count meno uno e includere esattamente gli endpoint.
264. Phase 19 non deve introdurre timing FPS easing renderer browser GUI GPU o raster logic.
265. Phase 19 deve restare indipendente da TopoDS BRep HLR e dalla geometria CAD.


## Phase 20 - End-to-End Orchestration and Final Hardening

### 20.1 Scopo

Phase 20 e il livello finale di composizione del core OrthoLearn.

Non ridefinisce gli algoritmi geometrici precedenti.

Li orchestra in modo esplicito, deterministico e portabile.

### 20.2 Endpoint finale

Phase 20 costituisce il final project freeze.

Dopo Phase 20 non sono previste nuove fasi architetturali nel progetto corrente.

### 20.3 ViewFrameSet2D

```text
ViewFrameSet2D
    front
    top
    bottom
    right
    left
    rear
```

Ogni campo e un ViewFrame.

La struttura rappresenta esattamente il canonical six-view set.

### 20.4 Metric layout mode

La scelta fra scala fissa e fit-to-sheet deve essere esplicita.

```text
FixedScaleLayoutSpec
    drawing_scale : DrawingScale

FitToSheetLayoutSpec
    marker type senza parametri impliciti
```

Non si usa None per scegliere silenziosamente il comportamento.

### 20.5 SectionRequest2D

```text
SectionRequest2D
    view_kind
    spec : FullSectionSpec2D
```

Una ViewKind puo comparire al massimo una volta nelle section requests.

FRONT TOP BOTTOM RIGHT LEFT e REAR sono tutti supportati.

### 20.6 Substitution semantics

Per una vista senza section request:

```text
view = build_view2d(source_shape, view_frame)
```

Per una vista con section request:

```text
section_view = build_full_section_view(...)
view = section_view.base_view
```

La section base view sostituisce quindi la normale View2D nella stessa posizione logica.

### 20.7 Cut contour separation

Il cut contour della Phase 18 resta un overlay distinto.

Non viene inserito negli otto HLR groups e non viene riclassificato come SHARP.

### 20.8 SectionGraphicPolicy2D

```text
SectionGraphicPolicy2D
    cut_style        : LineStyle2D
    hatch_style      : LineStyle2D
    hatch_spacing_mm : float
    hatch_angle_rad  : float
```

hatch_spacing_mm deve essere finito e strettamente positivo.

hatch_angle_rad deve essere finito e canonicalizzato nell intervallo [0,pi).

cut_style e hatch_style restano paper-space styles.

### 20.9 SectionRenderOverlay2D

```text
SectionRenderOverlay2D
    view_kind
    metric_placement
    cut_polylines
    hatch_segments
    graphic_policy
```

L overlay non modifica RenderSheet2D e non modifica gli otto HLR groups.

### 20.10 Cut contour rendering

Gli edge esatti del cut contour devono essere approssimati usando la stessa ApproximationPolicy2D della drawing pipeline.

La linear deflection resta definita in paper-space millimetres.

Non sono ammessi hardcoded section tolerances.

### 20.11 Hatching

Il tratteggio appartiene esclusivamente alle regioni materialmente tagliate dal piano.

Deve essere derivato dalla geometria planare di taglio del clipped_shape e non dal bounding box della vista.

### 20.12 Hatch geometry

Le hatch lines sono una famiglia di rette parallele nel piano di sezione.

La distanza fra rette, misurata sul foglio, e hatch_spacing_mm.

Le rette vengono ritagliate rispetto alle regioni materiali della sezione.

I vuoti e i fori non devono essere tratteggiati.

### 20.13 Hatch accuracy

Le intersezioni utilizzate per ritagliare le hatch lines devono derivare dalla geometria CAD esatta del piano di taglio.

Non e ammessa triangolazione delle facce sezionate.

### 20.14 Hatch semantics

Il tratteggio resta semanticamente distinto da:

```text
HLR line sets
cut contour
wireframe
```

### 20.15 OrthographicDocument2D

```text
OrthographicDocument2D
    source_shape
    view_frames
    views
    section_views
    logical_layout
    metric_layout
    styled_sheet
    vector_sheet
    render_sheet
    section_overlays
```

La source_shape viene preservata per identita.

### 20.16 build_orthographic_document

```text
build_orthographic_document(
    source_shape,
    view_frames,
    rear_placement,
    sheet_spec,
    layout_spec,
    model_unit_to_mm,
    gap_mm,
    style_policy,
    approximation_policy,
    section_requests,
    section_graphic_policy
) -> OrthographicDocument2D
```

Tutti i parametri che influenzano geometria o grafica devono essere espliciti.

### 20.17 Pipeline order

La costruzione deve rispettare:

```text
1. build six View2D or SectionView2D
2. substitute section base views where requested
3. compose_first_angle_layout
4. fixed metric layout oppure fit-to-sheet
5. style_metric_sheet
6. build_vector_sheet
7. build_render_sheet
8. build section overlays
9. construct OrthographicDocument2D
```

Nessun passaggio puo essere eseguito in ordine inverso per inferire dati precedenti.

### 20.18 Fixed scale

FixedScaleLayoutSpec deve usare layout_first_angle_on_sheet con il DrawingScale esplicito.

### 20.19 Fit to sheet

FitToSheetLayoutSpec deve usare fit_first_angle_layout_to_sheet.

La scala restituita dal fit rimane quella definita dalla Phase 13.

### 20.20 No silent fallback

Un errore di projection, HLR, section, layout, approximation o export deve propagare come errore esplicito con contesto di fase.

Non sono ammessi fallback mesh, renderer o scale relaxation.

### 20.21 Document SVG/PDF

Poiche Phase 17 resta congelata su RenderSheet2D, Phase 20 introduce wrapper document-level:

```text
export_document_svg(document, export_policy) -> str
export_document_pdf(document, export_policy) -> bytes
```

I wrapper devono preservare integralmente la semantica Phase 17 per la base RenderSheet2D e aggiungere gli overlay di sezione separatamente.

### 20.22 Overlay export order

L ordine deterministico e:

```text
base RenderSheet2D geometry
then section overlays in canonical ViewKind order
    cut contour first
    hatch second
```

### 20.23 Section export style

cut_style e hatch_style vengono serializzati con le stesse regole paper-space di Phase 17.

Non sono riscalati in base a DrawingScale.factor.

### 20.24 DocumentExportBundle

```text
DocumentExportBundle
    svg : str
    pdf : bytes
```

Entrambi gli output vengono generati dallo stesso OrthographicDocument2D e dalla stessa VectorExportPolicy2D.

### 20.25 Animation integration

La didactic animation resta distinta dal drawing document.

```text
OrthoLearnResult
    document
    exports
    cube_animation
```

cube_animation e una sequenza Phase 19 backend-neutral.

### 20.26 File I/O boundary

Il core Phase 20 non scrive automaticamente STEP, SVG, PDF, immagini o video su filesystem.

Gli output restano oggetti Python, str o bytes.

Adapter espliciti esterni possono effettuare file I/O.

### 20.27 Runtime portability

Il core finale deve richiedere esclusivamente Python e OCP per la geometria CAD.

FreeCAD non e una runtime dependency.

### 20.28 Nessun deployment requirement

Il core non richiede server, browser, database, network connection, GPU o GUI.

### 20.29 No global mutable state

La pipeline finale non deve dipendere da singleton mutabili, cache globali obbligatorie o configurazioni ambientali nascoste.

### 20.30 Determinismo

A parita di:

```text
source_shape
explicit policies
ViewFrameSet2D
section requests
RearPlacement
Python runtime
OCCT runtime
```

il risultato geometrico e grafico deve essere deterministico.

### 20.31 Runtime report

Una utility informativa puo esporre versioni Python e OCP.

Le versioni riportate non devono alterare il risultato geometrico.

### 20.32 Final acceptance

Il final freeze richiede:

```text
full pytest regression green
architecture contracts green
pip check green
git diff --check green
clean working tree
no FreeCAD runtime import
no GUI/browser/server dependency in core
deterministic SVG/PDF smoke test
deterministic cube animation smoke test
end-to-end six-view smoke test
end-to-end section-view smoke test
```

### 20.33 Piano operativo

```text
20.1 Architecture v4.0
20.2 orchestration request/result types
20.3 six-view end-to-end builder
20.4 section overlays + cut contour rendering
20.5 exact section hatching
20.6 document SVG/PDF wrappers
20.7 animation integration
20.8 portability hardening
20.9 end-to-end invariants
20.10 final audit + project freeze
```

### 20.34 Regole operative aggiuntive

266. Phase 20 deve essere il livello finale di orchestrazione e non deve ridefinire gli algoritmi geometrici congelati nelle fasi precedenti.
267. ViewFrameSet2D deve contenere esattamente FRONT TOP BOTTOM RIGHT LEFT e REAR.
268. La scelta fra fixed scale e fit-to-sheet deve essere rappresentata da tipi espliciti e non da valori None impliciti.
269. Una ViewKind puo avere al massimo una SectionRequest2D.
270. Una vista senza section request deve usare la normale build_view2d della source_shape.
271. Una vista con section request deve usare SectionView2D.base_view nella medesima posizione logica.
272. Il cut contour deve restare un overlay distinto e non deve essere inserito negli otto HLR groups.
273. SectionGraphicPolicy2D deve contenere cut_style hatch_style hatch_spacing_mm e hatch_angle_rad espliciti.
274. hatch_spacing_mm deve essere finito e strettamente positivo.
275. hatch_angle_rad deve essere finito e canonicalizzato in [0,pi).
276. SectionRenderOverlay2D deve restare distinto da RenderSheet2D e dai line sets HLR.
277. Il cut contour deve usare la stessa ApproximationPolicy2D della drawing pipeline senza hardcoded tolerance.
278. Il tratteggio deve essere generato esclusivamente nelle regioni materialmente tagliate.
279. I vuoti e i fori della sezione non devono essere tratteggiati.
280. La distanza fra hatch lines sul foglio deve essere esattamente hatch_spacing_mm.
281. Il clipping delle hatch lines deve derivare dalla geometria CAD esatta della sezione e non da triangolazione o bounding-box fill.
282. Hatch geometry cut contour e HLR geometry devono rimanere tre semantiche separate.
283. OrthographicDocument2D deve preservare source_shape e contenere tutti gli artefatti intermedi congelati necessari all audit.
284. build_orthographic_document deve ricevere esplicitamente tutte le policy che influenzano geometria layout stile approximation section e export-related document geometry.
285. La pipeline deve costruire le viste prima del logical layout e il logical layout prima del metric layout.
286. Lo styling deve avvenire dopo il metric layout e prima della vectorizzazione.
287. La curve approximation deve avvenire dopo la vectorizzazione esatta e una sola volta.
288. FixedScaleLayoutSpec deve usare il layout metrico a scala esplicita della Phase 13.
289. FitToSheetLayoutSpec deve usare esclusivamente il fit-to-sheet della Phase 13.
290. Nessuna failure della pipeline finale deve attivare fallback mesh renderer scale relaxation o filtering implicito.
291. export_document_svg e export_document_pdf devono preservare la geometria base Phase 17 e aggiungere overlay senza modificare RenderSheet2D.
292. Gli overlay devono essere esportati in canonical ViewKind order con cut contour prima del tratteggio.
293. cut_style e hatch_style devono restare paper-space styles senza drawing-scale rescaling.
294. DocumentExportBundle deve contenere SVG string e PDF bytes deterministici generati dallo stesso document.
295. La cube animation Phase 19 deve restare un output distinto dal drawing document.
296. Il core finale non deve effettuare file I/O implicito.
297. FreeCAD non deve essere una runtime dependency del core finale.
298. Il core finale non deve richiedere server browser database network GPU o GUI.
299. La pipeline finale non deve dipendere da stato globale mutabile o configurazioni ambientali nascoste.
300. Phase 20 deve terminare con full regression architecture contracts portability checks deterministic smoke tests clean working tree e final project freeze.
---
## Architecture v4.1 - Exact evaluation of HLR 2D edges
This revision corrects a latent compatibility assumption between
Phase 10 exact HLR and Phase 15 exact backend-neutral vector curves.
An HLR edge produced by:
`HLRBRep_HLRToShape(..., In3d=False)`
may be a valid geometric `TopoDS_Edge` for which:
`BRep_Tool.Curve_s(edge, ...)`
returns no 3D `Geom_Curve`.
Such an edge is not invalid and must not be omitted. OCCT may still
provide exact geometric evaluation through `BRepAdaptor_Curve`.
### Phase 15 corrective rules
301. Phase 10 remains unchanged: HLR extraction continues to use
`In3d=False`.
302. An HLR edge is not considered geometrically invalid merely because
`BRep_Tool.Curve_s(...)` returns a null handle.
303. Degenerated edges remain governed by the existing Phase 9/15
degenerated-edge policy and are not made valid by this correction.
304. `ExactVectorEdge2D.source_edge` remains the original enumerated
`TopoDS_Edge`; no replacement edge, fake edge, tessellation, or
reconstructed approximation may be introduced.
305. `ExactVectorEdge2D.source_line_set`, `metric_placement`,
`unit_scale_mm`, and source identity semantics remain unchanged.
306. The authoritative parameter domain remains the exact source-edge
domain returned by `BRep_Tool.Range_s(source_edge)`.
307. Exact evaluation first preserves the existing direct
`BRep_Tool.Curve_s(...)` path whenever a 3D curve is available.
308. If and only if the direct 3D curve is unavailable for a
non-degenerated geometric edge, exact evaluation may fall back to
`BRepAdaptor_Curve(source_edge)`.
309. The adaptor fallback is an exact OCCT geometric evaluator; it is
not curve discretization, tessellation, rendering, polyline conversion,
or mesh generation.
310. The adaptor handles the edge representation/location internally;
no additional `TopLoc_Location` transform may be reapplied by OrthoLearn.
311. Phase 16 continues to receive the same exact source edge and the
same authoritative parameter domain. Its paper-space deflection policy
and controlled discretization semantics remain unchanged.
312. A real `In3d=False` HLR edge that has no `Curve_s()` but is
evaluable by `BRepAdaptor_Curve` must pass through Phase 15 and Phase 16
without omission or semantic reclassification.
---
# Architecture v4.2 - Public Application Boundary
Core baseline:
`ortholearn-v4.1-final`
Public contract:
`Public API v1`
Phase 21 freezes only:
`Public API v1 Semantic Contract`
The Public API v1 Final Executable Contract and Complete
Serialization Contract remain reserved for Phase 22.
The authoritative dependency direction is:
Public API
→ Application Facade
→ Public/Internal Adapters
→ Frozen v4.1 Core
## Phase 21 - Stable Public OrthoLearn API
### 313. Phase 21 freeze scope
Phase 21 freezes the Public API v1 semantic contract:
request semantics, orientation semantics, public enums, layout
semantics, section semantics, result semantics, coordinate
conventions, units, error delivery semantics, error codes,
adapter responsibilities, dependency rules, and compatibility
guarantees.
It does not yet freeze the complete executable or serialization
contract.
### 314. Frozen core baseline
The public application boundary is built over:
`ortholearn-v4.1-final`
The frozen geometric algorithms are not reopened by Phase 21.
### 315. Independent public versioning
The public contract version is:
`Public API v1`
Client compatibility depends on this public version rather than
Architecture v4.2, core Git SHA, OCP version, internal class names,
or internal phase numbering.
### 316. Phase 21 is not the final executable freeze
The conceptual workflow is:
portable CAD input
+ OrthographicRequest
→ generate_orthographic_projection(...)
→ public OrthoLearnResult
The concrete public type of `cad_input` is not frozen in Phase 21.
### 317. Final Public API v1 freeze
The final executable and serializable freeze occurs only after
Phase 22 formalizes portable CAD input, artifact transport,
complete serialization, and the complete executable facade
signature.
### 318. Dependency direction
The only permitted architectural direction is:
Public API
→ Facade
→ Adapters
→ Frozen Core
The frozen core must not depend on the public API.
### 319. Forbidden public runtime types
The public contract must not expose OCP/OCCT or internal runtime
types including:
TopoDS_Shape
TopoDS_Edge
TopoDS_*
gp_Pnt
gp_Vec
gp_*
ViewFrame
TeachingFrame
View2D
StyledSheet2D
VectorSheet2D
RenderSheet2D
SectionView2D
OrthographicDocument2D
internal OrthoLearnResult
### 320. Public type closure
Recursive traversal of a public result must never reach an OCP or
internal-core runtime object.
The public result is translated data, not a wrapper containing an
`internal_result`.
### 321. Conceptual facade
The canonical semantic workflow is:
portable CAD input
+ OrthographicRequest
→ generate_orthographic_projection(...)
→ public OrthoLearnResult
Concrete `cad_input` representation is deferred to Phase 22.
### 322. Facade responsibilities
The facade may only:
validate public structure
→ translate public DTOs
→ invoke adapters
→ call frozen v4.1 pipeline
→ translate internal output
→ return public data
### 323. No geometry in the facade
The facade must not perform projection, ViewFrame mathematics,
HLR, visibility, CAD projection topology, section geometry,
first-angle geometry, curve approximation, hatching, or cube
unfolding/interpolation.
### 324. OrthographicRequest semantic structure
Public API v1 semantically defines an immutable:
OrthographicRequest
    api_version
    orientation
    layout
    sections
    animation
    output
The concrete Python constructor remains deferred to Phase 22.
### 325. Public API version field
A Public API v1 invocation semantically carries:
`api_version = "v1"`
Unsupported public versions map to:
`INVALID_API_VERSION`
### 326. OrientationSpec
OrientationSpec semantically contains:
view_origin_mm
front_normal
up_reference
`front_normal` and `up_reference` are dimensionless direction-like
values with exactly three finite numeric components.
### 327. Client normalization is not required
Clients are not required to normalize or orthogonalize
`front_normal` or `up_reference`.
### 328. Authoritative orientation geometry
Non-zero validation, non-parallel validation, normalization,
orthogonalization, TeachingFrame construction, and ViewFrame
construction remain authoritative in the frozen core/adaptation
path.
Orientation failures crossing the facade map to:
`INVALID_ORIENTATION`
### 329. Portable vector values
Public points and vectors are portable numerical values such as:
Vector3(x, y, z)
Point2(x, y)
They contain no OCP runtime objects.
### 330. Public ViewKind
Public API v1 defines a public ViewKind whose values are:
FRONT
TOP
BOTTOM
RIGHT
LEFT
REAR
The authoritative public canonical order is exactly:
FRONT
TOP
BOTTOM
RIGHT
LEFT
REAR
### 331. Public canonical ordering is adapter-authoritative
The public adapter normalizes views into the Public API v1
canonical order independently of the internal runtime order.
This normalization is representation adaptation, not geometry.
### 332. Public RearPlacement
Public API v1 defines:
RearPlacement.RIGHT
RearPlacement.LEFT
RIGHT means REAR is on the right side of the first-angle layout.
LEFT means REAR is on the left side.
The public enum is distinct from the internal enum.
### 333. Public layout semantics
Public API v1 distinguishes semantically:
FixedScale
FitToSheet
No implicit None/sentinel is part of the semantic contract.
### 334. Public dimensional units
Public dimensional application quantities are expressed in
millimetres unless explicitly stated otherwise.
This includes sheet dimensions, margins, section offsets,
graphic widths, hatch spacing, animation positions and 2D sheet
coordinates.
Orientation direction-like quantities are dimensionless.
`model_unit_to_mm` is not a client-facing parameter.
### 335. Public section semantics
A full-section request identifies at least:
view_kind
section_offset_mm
There may be at most one section request per ViewKind.
### 336. Section adaptation
The public millimetre offset is converted to the internal
section-depth representation only after CAD unit resolution.
The facade does not geometrically construct the section plane.
### 337. Structured data and artifacts are separate
Public API v1 distinguishes:
structured semantic result data
from:
generated artifacts
Artifacts are never the authoritative source of semantic document
information.
### 338. Public result root
The public result is semantically:
OrthoLearnResult
    api_version
    data
    artifacts
with:
api_version = "v1"
It does not contain the internal result object.
### 339. ProjectionData
Structured result data is semantically:
ProjectionData
    sheet
    views
    sections
    animation
### 340. Public sheet data
Sheet data includes semantic values for at least:
width_mm
height_mm
margins_mm
drawing_scale
### 341. Public view data
A public view describes at least:
view_kind
layout placement
2D render primitives
section status
without exposing internal CAD curves or HLR edges.
### 342. Public 2D geometry source
Public structured 2D geometry is adapted from the frozen
`RenderSheet2D` level.
The adapter performs:
RenderPolyline2D
→ public Polyline2D
It does not perform a second discretization.
### 343. Public line semantics
Public API v1 preserves public semantic categories equivalent to:
SHARP
SMOOTH_G1
SEWN_CN
OUTLINE
and:
VISIBLE
HIDDEN
using public enums independent from internal runtime enums.
### 344. SectionData
Cut contour and hatching remain semantically separate:
SectionData
    view_kind
    cut_contours
    hatch_segments
A frontend does not infer section semantics from SVG styling.
### 345. Public 2D coordinate convention
Public structured 2D document coordinates are sheet millimetres:
+x → right
+y → up
SVG Y-axis conversion remains an exporter-only concern.
### 346. AnimationData is structured data
AnimationData belongs to:
OrthoLearnResult.data.animation
It is not a generated artifact.
### 347. Public animation adaptation
Public animation contains portable numerical values equivalent to:
AnimationFrame
    progress
    faces
AnimationFacePose
    view_kind
    center
    right
    up
    normal
The adapter translates Phase 19 poses and does not perform new
interpolation or unfolding geometry.
### 348. Generated artifact kinds
Initial generated artifact kinds are:
SVG
PDF
AnimationData is not an artifact.
### 349. Artifact media-type semantics
SVG:
`image/svg+xml`
PDF:
`application/pdf`
These media-type meanings are frozen in Public API v1.
### 350. Artifact transport is deferred
Phase 21 does not freeze whether artifact payloads are represented
as UTF-8 text, raw binary, base64, resource descriptors, temporary
resources, or another portable carrier.
### 351. No Phase 21 base64 requirement
Phase 21 specifically does not require PDF payloads to be base64.
Artifact transport representation belongs to Phase 22.
### 352. Public DTO immutability
Public request values, result values, geometry values and ApiError
have immutable semantics after construction.
### 353. Portable semantic values
Public semantic data must be representable using portable values
equivalent to:
null
boolean
integer
finite floating-point number
string
ordered collection
string-keyed structured object
Interpretation must not require Python/OCP runtime instances.
### 354. Complete serialization remains deferred
Phase 21 freezes serialization eligibility and portable-value
semantics, but not the complete wire serialization schema.
### 355. Public facade failure delivery
The successful facade invocation returns a public OrthoLearnResult.
Failure of the facade invocation crosses the public boundary only
as:
`OrthoLearnApiError`
### 356. ApiError
OrthoLearnApiError contains an immutable portable error DTO:
ApiError
    api_version
    code
    message
    field_path
with:
api_version = "v1"
### 357. field_path grammar
When non-null, field_path uses:
field_path :=
    segment
    ( "." segment | "[" index "]" )*
segment :=
    [A-Za-z_][A-Za-z0-9_]*
index :=
    0 | [1-9][0-9]*
Collection indices are zero-based.
### 358. field_path roots
Canonical public field_path roots are:
request
cad_input
Examples include:
request.api_version
request.orientation.front_normal
request.animation.center_mm
request.sections[0].section_offset_mm
cad_input
If no specific input field is responsible:
field_path = null
### 359. Stable Public API v1 error codes
Public API v1 freezes at least:
INVALID_API_VERSION
INVALID_REQUEST
INVALID_ORIENTATION
INVALID_LAYOUT
INVALID_SECTION
INVALID_ANIMATION
INVALID_OUTPUT_REQUEST
INVALID_CAD_INPUT
UNSUPPORTED_CAD_FORMAT
CAD_IMPORT_FAILED
PROCESSING_FAILED
EXPORT_FAILED
### 360. Exception translation
Known public validation failures map to a specific INVALID_* code.
Orientation failures map to INVALID_ORIENTATION.
Animation public-domain failures map to INVALID_ANIMATION.
Known CAD failures map to the public CAD error model.
Known core processing failures map to PROCESSING_FAILED.
Known artifact production/adaptation failures map to EXPORT_FAILED.
### 361. Internal exceptions cannot cross the facade
Core/OCP exceptions must not escape the facade instead of
OrthoLearnApiError.
Public error payloads do not require knowledge of internal
exception classes, stack traces, memory addresses, filesystem
internals, or topology identifiers.
### 362. Adapter responsibilities
Adapters may:
map public enums to/from internal enums
map portable values to/from internal value objects
perform declared unit conversion
normalize public ordering
assemble frozen-core input objects
extract primitive public data
translate exceptions
prepare artifact carriers once Phase 22 defines them
Adapters may not perform HLR, projection, visibility, section
geometry, layout geometry, approximation, hatching, or cube-pose
interpolation.
### 363. OCP and dependency isolation
Public DTO, enum, error and semantic-contract modules do not import
OCP.
Internal adapters may use internal/OCP dependencies as necessary,
but runtime objects never cross into the public contract.
### 364. Semantic compatibility guarantee
Public API v1 freezes the meaning of existing request concepts,
orientation semantics, units, public enum meanings, canonical
public ordering, coordinate conventions, data/artifact separation,
AnimationData classification, artifact kinds/media types, error
delivery, error codes, field_path grammar, and adapter/core
responsibility boundaries.
Incompatible changes require a new Public API version.
### 365. Elements intentionally not frozen in Phase 21
Phase 21 does not freeze:
concrete CadInput type
exact callable signature involving CadInput
artifact payload carrier
PDF transport encoding
SVG transport carrier
complete serialized request schema
complete serialized result schema
complete executable facade signature
### 366. Additive compatibility
A Public API v1 extension is compatible only if it does not change
existing meanings, units, coordinate conventions, existing enum
semantics, error-code meanings, field_path grammar,
AnimationData classification, or artifact media types.
### 367. Enum and error-code stability
Published enum values and error codes cannot be renamed, removed,
reinterpreted, or reused with different meanings inside Public API
v1.
Human-readable ApiError.message is not a machine-readable
identifier.
### 368. Determinism
For identical CAD resource content, identical public semantic
request, identical Public API version, and identical frozen-core
behavior, public translation must be deterministically equivalent.
Adapters introduce no random UUID, current timestamp, temporary
path, hash-order-dependent ordering, or nondeterministic metadata.
### 369. Authoritative public ordering
API v1 authoritative ordering includes:
views:
FRONT, TOP, BOTTOM, RIGHT, LEFT, REAR
section collections:
ordered by canonical public ViewKind
animation face poses:
FRONT, TOP, BOTTOM, RIGHT, LEFT, REAR
animation frames:
in increasing progress order
### 370. Phase 21 semantic contract testing
Phase 21 contract tests freeze the semantic contract without
prematurely freezing Phase 22 executable/transport details.
### 371. Frozen-core regression requirement
Every Phase 21 checkpoint must leave the entire v4.1-derived
regression suite green.
### 372. Phase 21 freeze condition
Phase 21 may freeze only after semantic contract tests pass, the
v4.1-derived regression passes, and no frozen geometric algorithm
has been modified.
### 373. Public Model Frame
Public API v1 defines the Public Model Frame as the original STEP
coordinate reference expressed dimensionally in millimetres.
It introduces no public reorientation.
### 374. Final OrientationSpec semantics
OrientationSpec semantically contains:
view_origin_mm
front_normal
up_reference
`view_origin_mm` is a point in the Public Model Frame in
millimetres.
`front_normal` and `up_reference` are finite dimensionless
direction-like values expressed relative to the same frame axes.
### 375. Orientation geometry remains core-authoritative
The frozen relation remains:
Z_T = normalize(front_normal)
Y_T =
normalize(
    up_reference
    -
    (up_reference · Z_T) Z_T
)
X_T =
normalize(
    Y_T × Z_T
)
The public facade does not independently implement this geometry.
### 376. Authoritative section plane semantics
The public section semantics are a direct translation of frozen
Phase 18.
Let:
O = view origin
D = view direction
with D directed:
observer → object
The section plane is:
Q = O + d D
Public `section_offset_mm` represents the same dimensional `d`
after unit conversion.
### 377. Section-offset origin
`section_offset_mm = 0`
means the section plane passes through:
`OrientationSpec.view_origin_mm`
using the canonical direction of the requested view.
### 378. Section-offset sign
`section_offset_mm = +d`
moves the plane by distance d in the requested view direction:
observer → object
`section_offset_mm = -d`
moves the plane in the opposite direction:
object → observer
### 379. Retained material side
Frozen Phase 18 retains:
view_depth >= section_depth
Equivalently, for:
Q = O + dD
the retained half-space is the side containing:
Q + D
### 380. Animation input cannot depend on hidden defaults
Because ProjectionData.animation is always structured result data,
the facade cannot invent Phase 19 animation inputs.
OrthographicRequest therefore semantically includes `animation`.
### 381. AnimationSpec
Public API v1 defines:
AnimationSpec
    center_mm
    half_extent_mm
    frame_count
`center_mm` is a point in the Public Model Frame in millimetres.
`half_extent_mm` is finite and strictly positive.
The cube side is:
2 × half_extent_mm
`frame_count` is an integer >= 2 and boolean is not semantically
an integer.
### 382. AnimationFrame.progress
AnimationFrame.progress is finite and lies in:
[0, 1]
progress = 0:
closed projection-plane cube
progress = 1:
fully unfolded first-angle layout
No public clamping is introduced.
### 383. Animation sequence
For frame_count = N, frozen Phase 19 produces exactly N frames:
t_i = i / (N - 1)
for i = 0, ..., N - 1.
The public sequence therefore contains exact endpoints 0 and 1 and
is ordered by increasing progress.
### 384. AnimationFacePose.center
AnimationFacePose.center is the 3D center of the projection-plane
cube face.
It is expressed in the Public Model Frame in millimetres.
The adapter performs only unit/representation conversion.
### 385. AnimationFacePose basis
AnimationFacePose.right
AnimationFacePose.up
AnimationFacePose.normal
are dimensionless, unit-length, mutually orthogonal directions
forming a right-handed orthonormal basis:
right × up = normal
### 386. Animation normal orientation
In the closed configuration:
right = corresponding ViewFrame.right
up = corresponding ViewFrame.up
normal = corresponding view_normal
and:
view_normal = -view_direction
Since view_direction is observer → object, the closed face normal
is object → observer.
All basis directions are transported by the frozen rigid unfolding
rotation.
### 387. Fully unfolded orientation
At progress = 1 all faces are coplanar with FRONT and have FRONT
orientation.
Face centers obey the frozen Phase 12 first-angle layout.
### 388. Public animation face ordering
Within each AnimationFrame, face poses are normalized to:
FRONT
TOP
BOTTOM
RIGHT
LEFT
REAR
### 389. ProjectionData is authoritative and always produced
Every successful invocation produces authoritative structured
ProjectionData:
sheet
views
sections
animation
Its existence does not depend on artifact selection.
### 390. OrthographicRequest.output controls artifacts only
`OrthographicRequest.output` controls only which generated
artifacts are requested.
It does not control structured ProjectionData.
### 391. Initial artifact-selection domain
Public API v1 semantically permits:
no artifacts
SVG only
PDF only
SVG + PDF
### 392. Artifact selection cannot affect geometry/data
Changing only `OrthographicRequest.output` must not change
orientation, projection geometry, visibility, first-angle layout,
drawing scale, sections, structured views, structured line data,
AnimationData, or animation poses.
### 393. Meaning of an omitted artifact
An unrequested artifact simply has no produced/exposed artifact
payload.
Its omission does not remove corresponding structured semantic
data.
### 394. Concrete output representation remains deferred
The concrete Python DTO for `output` and concrete artifact payload
carriers remain Phase 22 concerns.
### 395. OrthoLearnApiError guarantee applies to facade invocation
`OrthoLearnApiError` is the only public failure channel of:
generate_orthographic_projection(...)
### 396. Complete facade failure translation
Failures arising during facade validation, input adaptation, CAD
boundary invocation, frozen-core invocation, structured output
adaptation, or artifact adaptation cross the facade only as
OrthoLearnApiError containing ApiError.
### 397. DTO-constructor behavior is not frozen in Phase 21
Phase 21 does not freeze the concrete exception behavior of future
Python DTO constructors.
### 398. Error contract-test scope
Phase 21 semantic tests require:
facade failure
→ OrthoLearnApiError only
They do not prematurely require a particular exception class from
individual DTO constructors.
### 399. Expanded Phase 21 freeze condition
The semantic freeze additionally requires explicit coverage of
Public Model Frame semantics, view_origin_mm, section offset
origin/sign, retained material side, AnimationSpec, animation
coordinate/basis semantics, ProjectionData/output separation, and
facade-only error delivery.
### 400. Phase 21 semantic status
Once the semantic contracts and v4.1-derived regression are green:
Public API v1 Semantic Contract
= FROZEN
Final executable and serialization contracts remain reserved for
Phase 22.
### 401. INVALID_ANIMATION is frozen
`INVALID_ANIMATION` is a stable Public API v1 machine-readable
error code.
### 402. Animation validation error mapping
Public-domain failures attributable to AnimationSpec map to
INVALID_ANIMATION rather than generic INVALID_REQUEST.
This applies at least to:
request.animation.center_mm
request.animation.half_extent_mm
request.animation.frame_count
These are canonical field_path values.
### 403. Finite-value and domain semantics
Public API v1 freezes:
OrientationSpec.view_origin_mm
= exactly three finite numeric components
AnimationSpec.center_mm
= exactly three finite numeric components
AnimationSpec.half_extent_mm
= finite and strictly > 0
section_offset_mm
= finite
AnimationSpec.frame_count
= integer >= 2
= boolean is not semantically an integer
These checks are public-domain validation rather than geometric
algorithm duplication.
### 404. Public Model Frame unit conversion
After Phase 22 resolves:
s = model_unit_to_mm
a dimensional point is converted by:
P_public_mm = s P_model
The allowed CAD-boundary transformation is uniform dimensional
rescaling only.
### 405. Frame preservation under unit conversion
Direction-like values preserve their geometric direction:
D_public = D_model
Unit conversion must not introduce:
rotation
translation
axis permutation
reflection
reorientation
non-uniform scaling
Therefore the Public Model Frame preserves:
same origin
same axis directions
same handedness
of the original STEP coordinate reference.
### 406. AnimationSpec is semantically mandatory
Every OrthographicRequest contains semantically exactly one
AnimationSpec.
The semantic request remains:
api_version
orientation
layout
sections
animation
output
### 407. View origin and animation center are independent inputs
OrientationSpec.view_origin_mm and AnimationSpec.center_mm are
independent public input points in the same Public Model Frame.
The adapter must not derive one from the other or force them to
coincide.
### 408. Final semantic contract coverage
Phase 21 tests additionally freeze:
INVALID_ANIMATION
AnimationSpec-specific error mapping
finite point domains
positive finite half_extent_mm
finite section_offset_mm
uniform model-unit conversion
frame origin/axes/handedness preservation
mandatory single AnimationSpec
independence of view_origin_mm and animation center_mm
### 409. Final Phase 21 freeze condition
Phase 21 freezes only after:
all Phase 21 semantic contract tests pass
full v4.1-derived regression remains green
pip check passes
git diff --check passes
no frozen geometric algorithm differs from ortholearn-v4.1-final
The resulting frozen status is:
Public API v1 Semantic Contract
= FROZEN
The complete executable and serialization contracts remain Phase
22 responsibilities.
---
## Phase 22 - Portable CAD Input/Output Boundary
### 410. Complete core-input classification
Every explicit degree of freedom required by the frozen v4.1
application pipeline belongs to exactly one category:
PUBLIC FIELD
PUBLIC API v1 FIXED PROFILE
CAD-BOUNDARY-DERIVED
There is no fourth category in which the facade obtains whatever
default happens to exist in a constructor, fixture, runtime,
library or ambient process state.
### 411. Public CadInput
Public API v1 defines the portable CAD input semantically as:
CadInput
    format
    content_base64
    source_name
It contains no filesystem path, open stream, file handle,
TopoDS_Shape, OCP object or internal core object.
### 412. Public CAD format
Public API v1 initially supports exactly:
STEP
STEP and STP filename extensions may be descriptive conventions,
but public format identity is determined only by CadInput.format.
### 413. Portable CAD byte carrier
CadInput.content_base64 represents the exact source CAD resource
bytes using the canonical Base64 representation defined by
rules 445-446.
Base64 is transport representation only and has no geometric
meaning.
### 414. source_name semantics
CadInput.source_name is optional informational metadata.
It is not a resource locator and has no filesystem semantics.
Its detailed grammar is frozen by rule 447.
### 415. Private temporary-resource adaptation
If the frozen v4.1 STEP loader requires a filesystem path, the
CAD boundary may:
decode exact input bytes
→ create a controlled private temporary STEP resource
→ invoke the frozen path-based STEP loader
→ remove the private temporary resource
The private path is not public identity and must not cross the
public boundary.
### 416. STEP transfer normalization
The Public API v1 CAD boundary is responsible for STEP unit
interpretation and transfer into an OCCT representation whose
dimensional coordinates are explicitly normalized to millimetres.
This must not rely on an accidental ambient target-unit default.
### 417. model_unit_to_mm after public STEP adaptation
After Public API v1 STEP adaptation, dimensional coordinates passed
to the frozen v4.1 pipeline are already in millimetres.
Therefore the boundary-derived value passed to the core is:
model_unit_to_mm = 1.0
model_unit_to_mm is not a public request field.
### 418. No double conversion
The boundary must not both:
normalize STEP coordinates to millimetres
and:
apply the original STEP-to-mm conversion factor again through
model_unit_to_mm.
Public Model Frame dimensional conversion occurs exactly once.
### 419. Public sheet specification
Sheet dimensions and margins are public layout values.
The public fields are:
width_mm
height_mm
margin_left_mm
margin_right_mm
margin_bottom_mm
margin_top_mm
Their exact semantics are completed by rule 443.
### 420. Public rear placement
RearPlacement is a required public layout value.
The facade does not inherit the internal convenience default
RearPlacement.RIGHT.
### 421. Public gap
gap_mm is a required public layout value.
It is finite, non-negative and expressed in millimetres.
The facade does not infer a value such as the 10 mm commonly used
by tests.
Its geometric meaning is frozen by rule 444.
### 422. Public fixed-scale layout
Fixed-scale mode contains one explicit drawing-scale factor.
The factor is finite and strictly positive.
In fixed-scale mode the adapter supplies no fit candidate scales to
the frozen core.
### 423. Public fit-to-sheet layout
Fit-to-sheet mode contains an explicit non-empty collection of
candidate drawing-scale factors.
Each factor is finite and strictly positive.
Boolean is not semantically a numeric drawing-scale factor.
The facade does not invent an ISO scale list or any other candidate
list.
### 424. Layout inputs are PUBLIC FIELD values
The following frozen v4.1 inputs are supplied by the public layout
contract:
sheet
rear_placement
gap_mm
layout mode
fixed drawing scale
fit candidate scales
### 425. Existing semantic request inputs
The following frozen v4.1 inputs originate from already-frozen
Public API v1 request concepts:
view_frames
← OrientationSpec
section_requests
← request.sections
cube center
cube half extent
frame count
← AnimationSpec
Adapters translate representation and units only.
### 426. Explicit STANDARD_V1 product profile
The v4.1 baseline provides no single authoritative public default
for:
DrawingStylePolicy
ApproximationPolicy2D
SectionGraphicPolicy2D
VectorExportPolicy2D
Public API v1 therefore defines an explicit product profile:
STANDARD_V1
STANDARD_V1 is an OrthoLearn product profile and does not claim to
be an ISO, UNI or other drafting-standard profile.
### 427. STANDARD_V1 DrawingStylePolicy
STANDARD_V1 assigns every canonical HLR semantic combination.
For all VISIBLE groups:
width_mm = 0.35
dash_pattern_mm = ()
For all HIDDEN groups:
width_mm = 0.18
dash_pattern_mm = (4.0, 2.0)
This applies explicitly to:
SHARP / VISIBLE
SHARP / HIDDEN
SMOOTH_G1 / VISIBLE
SMOOTH_G1 / HIDDEN
SEWN_CN / VISIBLE
SEWN_CN / HIDDEN
OUTLINE / VISIBLE
OUTLINE / HIDDEN
Line semantics remain separately represented even where styles are
shared.
### 428. STANDARD_V1 ApproximationPolicy2D
STANDARD_V1 explicitly fixes:
linear_deflection_mm = 0.1
angular_deflection_rad = 0.2
max_points_per_edge = 4096
These are controlled Phase 16 rendering parameters.
No second discretization stage is introduced.
### 429. STANDARD_V1 SectionGraphicPolicy2D
STANDARD_V1 explicitly fixes:
cut_style.width_mm = 0.50
cut_style.dash_pattern_mm = ()
hatch_style.width_mm = 0.18
hatch_style.dash_pattern_mm = ()
hatch_spacing_mm = 2.0
hatch_angle_rad = pi / 4
Section geometry and exact clipping remain frozen-core
responsibilities.
### 430. STANDARD_V1 VectorExportPolicy2D
STANDARD_V1 explicitly fixes:
decimal_places = 3
This is an artifact representation policy and does not alter
structured geometric data.
### 431. Output selection controls actual artifact generation
OrthographicRequest.output determines which artifact exporters are
invoked.
An unrequested SVG or PDF must not be generated merely to be
discarded afterward.
### 432. Public facade may orchestrate frozen components
Because the frozen convenience build_ortholearn_result() builds the
complete export bundle, the public facade is not required to call
that convenience wrapper.
It may instead orchestrate already-frozen components:
build_orthographic_document(...)
→ structured-data adaptation
build_cube_unfolding_sequence(...)
→ AnimationData adaptation
SVG exporter only if SVG requested
PDF exporter only if PDF requested
This orchestration introduces no geometric algorithm.
### 433. Public ArtifactPayload
Generated artifacts are represented semantically as:
ArtifactPayload
    kind
    media_type
    encoding
    content
### 434. Public SVG carrier
SVG is represented as:
kind = "SVG"
media_type = "image/svg+xml"
encoding = "utf-8"
content = SVG text string
### 435. Public PDF carrier
PDF is represented as:
kind = "PDF"
media_type = "application/pdf"
encoding = "base64"
content = canonical RFC 4648 Base64 string
### 436. Canonical artifact ordering
If both artifacts are requested, public artifact ordering is:
SVG
PDF
If neither artifact is requested, the public artifact collection is
empty.
### 437. CAD-boundary error mapping
At minimum:
invalid Base64
empty decoded CAD content
invalid source_name
→ INVALID_CAD_INPUT
unsupported CadInput.format
→ UNSUPPORTED_CAD_FORMAT
STEP read or transfer failure
→ CAD_IMPORT_FAILED
When identifiable, field_path points to the responsible public
field.
### 438. No filename-based CAD semantics
source_name and private temporary paths do not determine:
CAD format
unit conversion
geometry
orientation
layout
structured result data
artifact kind
Public CadInput.format is authoritative.
### 439. Complete frozen-core input resolution
After rules 410-438, every explicit input needed by the frozen
application pipeline has exactly one source:
PUBLIC FIELD
PUBLIC API v1 FIXED PROFILE
CAD-BOUNDARY-DERIVED
No accidental default remains.
### 440. Phase 22.2-22.3 base freeze requirements
Portable CAD semantics, public layout ownership, explicit
STANDARD_V1 policy, selective artifact generation, artifact
carriers, error mapping and absence of frozen-core changes must all
be contract-tested before Phase 22.2-22.3 freeze.
### 441. Public drawing-scale semantics
Let s be the public drawing-scale factor.
For a model length already expressed in millimetres:
L_sheet_mm = s × L_model_mm
Therefore:
s = 1.0 means 1:1
s = 0.5 means 1:2
s = 2.0 means 2:1
The factor is finite and strictly positive.
The same numerical semantics applies to every candidate_scales
factor.
### 442. Fit candidate-scale semantics
candidate_scales is a finite non-empty collection of admissible
drawing-scale factors.
Its input order has no geometric meaning.
The same candidate values in a different input order must produce
the same selected drawing-scale factor.
Duplicate factors do not change the semantic fit result.
The frozen v4.1 core remains authoritative for selecting the
largest candidate factor satisfying the sheet-layout constraints.
The facade implements no independent scale-selection algorithm.
### 443. Exact public sheet semantics
The public sheet fields are:
width_mm
height_mm
margin_left_mm
margin_right_mm
margin_bottom_mm
margin_top_mm
width_mm and height_mm are finite and strictly positive.
All four margins are finite and non-negative.
The printable dimensions are exactly:
printable_width_mm =
width_mm - margin_left_mm - margin_right_mm
printable_height_mm =
height_mm - margin_bottom_mm - margin_top_mm
Both printable dimensions must be strictly positive.
The four named sides are semantically distinct.
### 444. Exact public gap_mm semantics
gap_mm is the public translation of the frozen Phase 13 metric-gap
parameter.
It is finite, non-negative and expressed in millimetres.
It represents at least the requested clear separation between the
metric envelopes of adjacent logical first-angle layout bands.
For two horizontally adjacent logical bands, the corresponding
right-hand band envelope must begin at least gap_mm after the
left-hand band envelope ends.
The equivalent rule applies vertically to adjacent logical rows.
gap_mm is not a distance between:
view origins
view centers
arbitrary pairs of views
The layout preserves first-angle alignment and does not
individually recenter views to satisfy gap_mm.
Concrete anchors and envelopes remain frozen-core responsibilities.
### 445. Canonical RFC 4648 Base64
Any Public API v1 payload whose encoding is "base64" uses Standard
RFC 4648 Base64 only.
The alphabet is:
A-Z
a-z
0-9
+
/
Canonical representation requires "=" padding when required.
It contains:
no whitespace
no spaces
no tabs
no line breaks
no URL-safe "-" or "_" alphabet
Decoding is strict.
Canonicality is verified by:
strict decode
→ canonical Standard RFC 4648 re-encode
→ exact string equality with the original representation
A decodable but non-canonical string is invalid.
### 446. CAD and PDF canonical Base64
CadInput.content_base64 uses rule 445.
After strict decoding, decoded CAD bytes must be non-empty.
Violation maps to:
INVALID_CAD_INPUT
with:
field_path = cad_input.content_base64
Public PDF ArtifactPayload.content uses the same canonical Standard
RFC 4648 Base64 representation.
PDF Base64 adaptation does not alter the deterministic PDF bytes.
### 447. source_name grammar
CadInput.source_name is:
null
or:
a non-empty informational basename
When present it must not be:
""
"."
".."
It must not contain:
"/"
"\"
NUL
It must not begin with a drive/path prefix such as:
[A-Za-z]:
and must not represent an absolute, relative or UNC filesystem
path.
An invalid source_name maps to:
INVALID_CAD_INPUT
with:
field_path = cad_input.source_name
### 448. source_name never determines format
source_name does not determine:
CadInput.format
unit handling
geometry
cache identity
temporary path
projection result
artifact kind
CadInput.format is the only public authoritative CAD-format field.
Filename extensions are informational only.
### 449. STANDARD_V1 totality
STANDARD_V1 explicitly supplies every semantic degree of freedom
required by:
DrawingStylePolicy
ApproximationPolicy2D
SectionGraphicPolicy2D
VectorExportPolicy2D
For DrawingStylePolicy all eight canonical semantic entries and
their LineStyle2D values are explicitly supplied by rule 427.
ApproximationPolicy2D is completely supplied by rule 428.
SectionGraphicPolicy2D is completely supplied by rule 429.
VectorExportPolicy2D is completely supplied by rule 430.
No semantically relevant value may come from a constructor default,
runtime default, fixture default or ambient process state.
### 450. Invocation-deterministic STEP target-unit reservation
STEP target-unit configuration to millimetres must be
invocation-deterministic.
A Public API invocation result must not depend on:
a previous invocation
another concurrent invocation
library initialization order
external OCCT activity
leaked ambient process state
Before the Final Executable Freeze, the concrete OCCT target-unit
mechanism must be verified.
If that mechanism modifies shared process state, Phase 22 must
freeze an explicit isolation/concurrency strategy such as an
appropriate serialized critical section, save/set/restore
discipline, process isolation, or another verified equivalent.
This strategy must not emerge accidentally from implementation.
### 451. Required Phase 22.2-22.3 contract coverage
Contract tests must freeze at least:
L_sheet_mm = s × L_model_mm
1.0 means 1:1
0.5 means 1:2
2.0 means 2:1
candidate order independence
four named margins
printable-width formula
printable-height formula
adjacent-logical-band gap semantics
strict canonical CAD Base64
canonical public PDF Base64
source_name path isolation
source_name/format independence
STANDARD_V1 total policy binding
invocation-deterministic STEP target-unit requirement
explicit pre-final-freeze concurrency/isolation decision
### 452. Phase 22.2-22.3 final freeze condition
Phase 22.2 and Phase 22.3 may freeze only when:
all rules 410-452 are present
all Phase 22.2-22.3 contract tests pass
the complete v4.1-derived regression passes
pip check passes
git diff --check passes
src/orthocore remains unchanged from ortholearn-v4.1-final
Successful completion freezes:
Phase 22.2
Portable CAD and Layout Boundary
FROZEN
Phase 22.3
Explicit Public API v1 Rendering Profile
FROZEN
The following remain deferred:
exact public DTO graph
exact executable facade signature
complete structured-result schema
complete wire serialization graph
concrete STEP target-unit isolation mechanism
These must be resolved before the Public API v1 Final Executable +
Serializable Freeze.
---
## Phase 22.4 - Exact Public DTO Graph, Facade and Serialization Contract
### 453. Public API v1 namespace
The canonical Public API v1 Python namespace is:
ortholearn.api.v1
The canonical facade symbol is:
ortholearn.api.v1.generate_orthographic_projection
Public clients do not import OCP or orthocore implementation
objects.
### 454. Canonical Public API v1 orders
The canonical public ViewKind order is:
FRONT
TOP
BOTTOM
RIGHT
LEFT
REAR
The canonical public line-semantic order is:
SHARP / VISIBLE
SHARP / HIDDEN
SMOOTH_G1 / VISIBLE
SMOOTH_G1 / HIDDEN
SEWN_CN / VISIBLE
SEWN_CN / HIDDEN
OUTLINE / VISIBLE
OUTLINE / HIDDEN
The canonical artifact order is:
SVG
PDF
These orders are independent of Python Enum declaration order and
of internal core Enum values.
### 455. Exact public enum wire values
CadFormat:
STEP = "STEP"
ViewKind:
FRONT = "FRONT"
TOP = "TOP"
BOTTOM = "BOTTOM"
RIGHT = "RIGHT"
LEFT = "LEFT"
REAR = "REAR"
RearPlacement:
RIGHT = "RIGHT"
LEFT = "LEFT"
LayoutMode:
FIXED_SCALE = "FIXED_SCALE"
FIT_TO_SHEET = "FIT_TO_SHEET"
LineKind:
SHARP = "SHARP"
SMOOTH_G1 = "SMOOTH_G1"
SEWN_CN = "SEWN_CN"
OUTLINE = "OUTLINE"
Visibility:
VISIBLE = "VISIBLE"
HIDDEN = "HIDDEN"
ArtifactKind:
SVG = "SVG"
PDF = "PDF"
ArtifactEncoding:
UTF8 = "utf-8"
BASE64 = "base64"
ApiErrorCode contains exactly the Phase 21 public error-code
meanings.
### 456. Primitive public DTOs
Public API v1 defines immutable:
Point2Mm
    x_mm
    y_mm
Point3Mm
    x_mm
    y_mm
    z_mm
Vector3
    x
    y
    z
Rect2Mm
    xmin_mm
    ymin_mm
    xmax_mm
    ymax_mm
LineStyleData
    width_mm
    dash_pattern_mm
Segment2D
    start
    end
All numeric values are finite.
Point and rectangle coordinates are millimetres.
Vector3 components are dimensionless.
LineStyleData values are paper-space values.
dash_pattern_mm is an immutable tuple of finite non-negative
millimetre lengths.
### 457. Exact CadInput DTO
CadInput has exactly:
format
content_base64
source_name
with:
format : CadFormat
content_base64 : str
source_name : str | None
Rules 411-418 and 445-448 remain authoritative for its semantics.
### 458. Exact OrientationSpec DTO
OrientationSpec has exactly:
view_origin_mm
front_normal
up_reference
with:
view_origin_mm : Point3Mm
front_normal : Vector3
up_reference : Vector3
The client is not required to normalize or orthogonalize the two
direction vectors.
### 459. Exact SheetSpec DTO
SheetSpec has exactly:
width_mm
height_mm
margin_left_mm
margin_right_mm
margin_bottom_mm
margin_top_mm
Rule 443 remains authoritative.
No paper-size preset is implicit.
### 460. Exact public layout union
Public layout is exactly one of:
FixedScaleLayout
or:
FitToSheetLayout
FixedScaleLayout has exactly:
sheet
rear_placement
gap_mm
drawing_scale_factor
FitToSheetLayout has exactly:
sheet
rear_placement
gap_mm
candidate_scales
The serialized discriminator is LayoutMode.
### 461. FixedScaleLayout executable semantics
drawing_scale_factor is finite and strictly positive.
Its dimensional meaning is:
L_sheet_mm =
drawing_scale_factor * L_model_mm
FixedScaleLayout contains no candidate scale field.
### 462. FitToSheetLayout executable semantics
candidate_scales is initially accepted as an immutable non-empty
tuple of numeric factors.
Each factor is finite and strictly positive.
Boolean is not a numeric scale factor.
For canonical Public API representation, candidate_scales is
normalized to:
unique factors
sorted in strictly descending numeric order
Therefore input ordering and duplicate factors have no semantic or
serialized effect.
The frozen v4.1 fit algorithm remains authoritative for selecting
the largest factor that fits.
### 463. Exact SectionRequest DTO
SectionRequest has exactly:
view_kind
section_offset_mm
with:
view_kind : ViewKind
section_offset_mm : finite float
At most one section may be requested for a given ViewKind.
The public sections tuple is normalized to canonical public
ViewKind order.
### 464. Exact AnimationSpec DTO
AnimationSpec has exactly:
center_mm
half_extent_mm
frame_count
with:
center_mm : Point3Mm
half_extent_mm :
finite and strictly positive
frame_count :
integer >= 2
Boolean is not a valid frame_count.
### 465. Exact OutputSpec DTO
OutputSpec has exactly:
artifacts
artifacts selects any subset of:
SVG
PDF
Duplicate artifact kinds are invalid.
The collection has set-like selection semantics and is normalized
to canonical order:
SVG
PDF
An empty tuple means no artifact output.
### 466. Exact OrthographicRequest DTO
OrthographicRequest has exactly:
api_version
orientation
layout
sections
animation
output
with:
api_version : str
orientation : OrientationSpec
layout : FixedScaleLayout | FitToSheetLayout
sections : tuple[SectionRequest, ...]
animation : AnimationSpec
output : OutputSpec
api_version must equal exactly:
"v1"
Exactly one AnimationSpec is mandatory.
### 467. Exact facade signature
The canonical executable Public API v1 facade is:
generate_orthographic_projection(
    cad_input: CadInput,
    request: OrthographicRequest,
) -> OrthoLearnResult
No filesystem path, TopoDS object, OCP object, internal ViewFrame,
internal policy, model_unit_to_mm value or private temporary
resource appears in the signature.
### 468. Public DTO immutability
Every Public API v1 DTO is immutable after successful
construction.
Python public collections use tuple semantics.
Wire arrays preserve their canonical semantic order where an order
is frozen by this contract.
### 469. DTO constructor validation and facade error scope
Public DTO constructors validate their own local structural and
value domains.
They may raise ordinary:
TypeError
ValueError
Constructor exception classes and message text do not alter the
Phase 21 facade contract.
Once generate_orthographic_projection(...) is invoked, every
failure crossing that facade is translated exclusively to
OrthoLearnApiError.
### 470. Portable wire-value universe
The complete Public API v1 wire model uses only:
null
boolean
integer
finite number
string
array
string-keyed object
Serialized numeric values never contain:
NaN
positive infinity
negative infinity
Python tuples serialize as arrays.
Public Enums serialize using the exact strings frozen by rule 455.
### 471. Primitive wire schemas
Point2Mm:
{
  "x_mm": number,
  "y_mm": number
}
Point3Mm:
{
  "x_mm": number,
  "y_mm": number,
  "z_mm": number
}
Vector3:
{
  "x": number,
  "y": number,
  "z": number
}
Rect2Mm:
{
  "xmin_mm": number,
  "ymin_mm": number,
  "xmax_mm": number,
  "ymax_mm": number
}
LineStyleData:
{
  "width_mm": number,
  "dash_pattern_mm": [number, ...]
}
Segment2D:
{
  "start": Point2Mm,
  "end": Point2Mm
}
### 472. Exact CadInput wire schema
CadInput:
{
  "format": "STEP",
  "content_base64": string,
  "source_name": string | null
}
content_base64 obeys canonical Standard RFC 4648 Base64.
### 473. Exact orientation and sheet wire schemas
OrientationSpec:
{
  "view_origin_mm": Point3Mm,
  "front_normal": Vector3,
  "up_reference": Vector3
}
SheetSpec:
{
  "width_mm": number,
  "height_mm": number,
  "margin_left_mm": number,
  "margin_right_mm": number,
  "margin_bottom_mm": number,
  "margin_top_mm": number
}
### 474. Exact fixed-layout wire schema
FixedScaleLayout:
{
  "mode": "FIXED_SCALE",
  "sheet": SheetSpec,
  "rear_placement": "RIGHT" | "LEFT",
  "gap_mm": number,
  "drawing_scale_factor": number
}
candidate_scales is absent.
### 475. Exact fit-layout wire schema
FitToSheetLayout:
{
  "mode": "FIT_TO_SHEET",
  "sheet": SheetSpec,
  "rear_placement": "RIGHT" | "LEFT",
  "gap_mm": number,
  "candidate_scales": [number, ...]
}
candidate_scales uses the canonical unique strictly-descending
representation from rule 462.
drawing_scale_factor is absent.
### 476. Exact OrthographicRequest wire schema
OrthographicRequest:
{
  "api_version": "v1",
  "orientation": OrientationSpec,
  "layout": FixedScaleLayout | FitToSheetLayout,
  "sections": [
    {
      "view_kind": ViewKind,
      "section_offset_mm": number
    },
    ...
  ],
  "animation": {
    "center_mm": Point3Mm,
    "half_extent_mm": number,
    "frame_count": integer
  },
  "output": {
    "artifacts": [ArtifactKind, ...]
  }
}
sections is in canonical ViewKind order.
output.artifacts is in canonical SVG, PDF order.
### 477. Structured-result source of truth
Public structured geometry is adapted only from frozen v4.1
structured objects.
Specifically:
sheet/layout data
← OrthographicDocument2D.metric
view polylines
← OrthographicDocument2D.render
section cut contours and hatches
← OrthographicDocument2D.overlays
animation
← build_cube_unfolding_sequence(...)
Artifacts are never parsed to reconstruct structured data.
### 478. Exact Polyline2D result DTO
Polyline2D has exactly:
points
where:
points : tuple[Point2Mm, ...]
Every public point is copied directly from the SheetPoint2D stored
in a frozen PolylineVertex2D.
The internal curve parameter is not public structured geometry and
is not serialized.
The adapter performs no second approximation, fitting,
interpolation or curve reconstruction.
Polyline point order is preserved exactly.
### 479. Exact LineGroup2D result DTO
LineGroup2D has exactly:
kind
visibility
style
polylines
with:
kind : LineKind
visibility : Visibility
style : LineStyleData
polylines : tuple[Polyline2D, ...]
### 480. Line-group semantic adaptation
Each RenderPlacedView2D contains exactly eight RenderLineSet2D
groups whose frozen source chain preserves canonical StyledLineSet2D
identity and order.
The public adapter maps those eight positions to the canonical
public semantic order frozen by rule 454.
It does not geometrically reclassify edges.
Internal HlrEdgeKind and HlrVisibility string values such as:
"sharp"
"visible"
are not public wire values.
The public values are the uppercase strings frozen by rule 455.
The style of each public group is copied from the corresponding
frozen StyledLineSet2D.style.
Empty line groups remain present with:
polylines = ()
### 481. Exact SheetData result DTO
SheetData has exactly:
width_mm
height_mm
margin_left_mm
margin_right_mm
margin_bottom_mm
margin_top_mm
printable_width_mm
printable_height_mm
drawing_scale_factor
gap_mm
rear_placement
All dimensional values are millimetres.
drawing_scale_factor is the actual scale contained in the frozen
MetricSheetLayout2D.
For FIT_TO_SHEET it is therefore the actual scale selected by the
frozen core, not merely a requested candidate.
### 482. Exact ViewData result DTO
ViewData has exactly:
view_kind
anchor_mm
bounds_mm
line_groups
with:
view_kind : ViewKind
anchor_mm : Point2Mm
bounds_mm : Rect2Mm
line_groups : tuple[LineGroup2D, ...]
The six RenderSheet2D placements are associated by frozen canonical
position with public ViewKinds in rule-454 order.
anchor_mm is copied from MetricPlacedView2D.anchor_mm.
bounds_mm is copied from MetricPlacedView2D.sheet_bounds.
No spatial reclassification is performed by the adapter.
### 483. Exact SectionData result DTO
SectionData has exactly:
view_kind
cut_style
hatch_style
hatch_spacing_mm
hatch_angle_rad
cut_contours
hatch_segments
with:
view_kind : ViewKind
cut_style : LineStyleData
hatch_style : LineStyleData
hatch_spacing_mm : finite positive millimetres
hatch_angle_rad : finite radians
cut_contours :
tuple[Polyline2D, ...]
hatch_segments :
tuple[Segment2D, ...]
### 484. One-to-one section adaptation
Every frozen SectionRenderPolyline2D becomes exactly one public
Polyline2D.
Its PolylineVertex2D.point sequence is copied in the same order.
The adapter does not:
join
merge
close
split
geometrically reorder
reconstruct
cut contours.
Every frozen SectionHatchSegment2D becomes exactly one Segment2D.
Its start and end SheetPoint2D values are copied directly.
SectionData items are normalized to canonical public ViewKind
order.
Only views having a frozen section overlay appear in sections.
### 485. Exact AnimationFacePose DTO
AnimationFacePose has exactly:
view_kind
center_mm
right
up
normal
with:
view_kind : ViewKind
center_mm : Point3Mm
right : Vector3
up : Vector3
normal : Vector3
The pose values are representation adaptations of
CubeFacePose3D only.
### 486. Exact AnimationFrame DTO
AnimationFrame has exactly:
progress
faces
with:
progress : finite number in [0, 1]
faces :
tuple[AnimationFacePose, ...]
Every public frame contains exactly six faces normalized to
canonical public ViewKind order:
FRONT
TOP
BOTTOM
RIGHT
LEFT
REAR
### 487. Exact AnimationData DTO
AnimationData has exactly:
frames
frames is an immutable tuple[AnimationFrame, ...].
For request.animation.frame_count = N:
len(frames) = N
and:
progress_i = i / (N - 1)
for:
i = 0 ... N - 1
The exact Phase 19 rigid-animation semantics remain authoritative.
### 488. Exact ProjectionData DTO
ProjectionData has exactly:
sheet
views
sections
animation
with:
sheet : SheetData
views :
tuple[ViewData, ...]
containing exactly six canonical public views
sections :
tuple[SectionData, ...]
in canonical public ViewKind order
animation :
AnimationData
### 489. Exact ArtifactPayload DTO
ArtifactPayload has exactly:
kind
media_type
encoding
content
SVG requires:
kind = SVG
media_type = "image/svg+xml"
encoding = UTF8
content = SVG text
PDF requires:
kind = PDF
media_type = "application/pdf"
encoding = BASE64
content = canonical Standard RFC 4648 Base64
### 490. Exact OrthoLearnResult DTO
OrthoLearnResult has exactly:
api_version
data
artifacts
with:
api_version = "v1"
data : ProjectionData
artifacts : tuple[ArtifactPayload, ...]
Only requested artifacts are present.
Artifact order is canonical:
SVG
PDF
### 491. Exact result wire graph
OrthoLearnResult serializes as:
{
  "api_version": "v1",
  "data": {
    "sheet": {
      "width_mm": number,
      "height_mm": number,
      "margin_left_mm": number,
      "margin_right_mm": number,
      "margin_bottom_mm": number,
      "margin_top_mm": number,
      "printable_width_mm": number,
      "printable_height_mm": number,
      "drawing_scale_factor": number,
      "gap_mm": number,
      "rear_placement": RearPlacement
    },
    "views": [
      {
        "view_kind": ViewKind,
        "anchor_mm": Point2Mm,
        "bounds_mm": Rect2Mm,
        "line_groups": [
          {
            "kind": LineKind,
            "visibility": Visibility,
            "style": LineStyleData,
            "polylines": [
              {
                "points": [Point2Mm, ...]
              },
              ...
            ]
          },
          ...
        ]
      },
      ...
    ],
    "sections": [
      {
        "view_kind": ViewKind,
        "cut_style": LineStyleData,
        "hatch_style": LineStyleData,
        "hatch_spacing_mm": number,
        "hatch_angle_rad": number,
        "cut_contours": [Polyline2D, ...],
        "hatch_segments": [Segment2D, ...]
      },
      ...
    ],
    "animation": {
      "frames": [
        {
          "progress": number,
          "faces": [
            {
              "view_kind": ViewKind,
              "center_mm": Point3Mm,
              "right": Vector3,
              "up": Vector3,
              "normal": Vector3
            },
            ...
          ]
        },
        ...
      ]
    }
  },
  "artifacts": [ArtifactPayload, ...]
}
Rules 478-490 are normative components of this wire graph.
### 492. JSON-like ordering semantics
String-keyed object member order has no semantic meaning.
Array order is semantic only where this architecture explicitly
freezes an order.
No particular JSON whitespace, indentation or object-key textual
ordering is part of Public API v1 compatibility.
### 493. Exact ApiError executable DTO
ApiError has exactly:
api_version
code
message
field_path
with:
api_version = "v1"
code : ApiErrorCode
message : non-empty string
field_path : str | None
Its wire representation is:
{
  "api_version": "v1",
  "code": ApiErrorCode,
  "message": string,
  "field_path": string | null
}
### 494. Exact OrthoLearnApiError public exception
OrthoLearnApiError is the only exception allowed to cross
generate_orthographic_projection(...).
It exposes exactly one public structured error payload:
error : ApiError
Transport layers serialize error.error using rule 493.
Python exception formatting is not part of the portable wire
contract.
### 495. No internal identity leakage
The following internal concepts never appear as public DTO fields:
source
source_edge
source_line_set
logical_placement
metric_placement
source_shape
parameter
TopoDS_Shape
TopoDS_Edge
ViewFrame
OrthographicDocument2D
RenderSheet2D
OCP objects
Internal identity links may be traversed by the adapter only to
read already-frozen semantic/style information.
They are never exposed.
### 496. Selective frozen exporter invocation
The facade always produces ProjectionData on successful processing.
For artifacts:
SVG absent
→ SVG exporter is not invoked
PDF absent
→ PDF exporter is not invoked
SVG present
→ frozen document SVG exporter is invoked exactly as required
PDF present
→ frozen document PDF exporter is invoked exactly as required
Artifact selection cannot change structured ProjectionData.
### 497. Exact per-invocation STEP reader sequence
Public API v1 STEP ingestion uses one fresh STEPControl_Reader per
facade invocation.
The sequence is:
1. strictly decode CadInput.content_base64
2. create private temporary STEP resource
3. create fresh STEPControl_Reader
4. call ReadFile(private_path)
5. require IFSelect_RetDone
6. call SetSystemLengthUnit(1.0)
7. require SystemLengthUnit() == 1.0
8. call TransferRoots()
9. require transferred root count > 0
10. call OneShape()
11. require non-null shape
SetSystemLengthUnit(1.0) is intentionally executed after ReadFile
and before TransferRoots.
The target system length unit is millimetres.
The transferred shape supplied to frozen v4.1 processing therefore
uses:
model_unit_to_mm = 1.0
### 498. STEP target-unit isolation and temporary-resource rules
The Public API v1 adapter must not mutate:
Interface_Static xstep.cascade.unit
Interface_Static.SetCVal_s(...)
a global DE_Wrapper
another invocation's STEPControl_Reader
Target-unit configuration is private to the fresh reader/model used
by one invocation.
No process-global lock is required merely to protect this
per-reader target-unit setting.
This rule does not claim that every unrelated OCCT operation is
universally thread-safe.
The private temporary pathname:
is derived from CadInput.format, not source_name
is never public data
is cleaned up on success and failure paths
A cleanup failure must not replace an already established primary
facade failure.
The frozen orthocore.io.step.read_step(path) helper remains
unchanged and need not be used by the public adapter.
### 499. Final facade error and field_path mapping
generate_orthographic_projection(...) maps at least:
unsupported request.api_version
→ INVALID_API_VERSION
invalid request root/type
→ INVALID_REQUEST
orientation validation/adaptation failure
→ INVALID_ORIENTATION
sheet/layout/rear/gap/scale failure
→ INVALID_LAYOUT
section failure
→ INVALID_SECTION
animation failure
→ INVALID_ANIMATION
output selection failure
→ INVALID_OUTPUT_REQUEST
CadInput/Base64/source_name failure
→ INVALID_CAD_INPUT
unsupported CAD format
→ UNSUPPORTED_CAD_FORMAT
STEP read/transfer/null-shape failure
→ CAD_IMPORT_FAILED
frozen-core projection/layout/section processing failure
→ PROCESSING_FAILED
requested exporter or artifact-adaptation failure
→ EXPORT_FAILED
The most specific identifiable canonical field_path is used.
Examples include:
cad_input
cad_input.format
cad_input.content_base64
cad_input.source_name
request
request.api_version
request.orientation.view_origin_mm
request.orientation.front_normal
request.orientation.up_reference
request.layout
request.layout.sheet.width_mm
request.layout.sheet.height_mm
request.layout.sheet.margin_left_mm
request.layout.sheet.margin_right_mm
request.layout.sheet.margin_bottom_mm
request.layout.sheet.margin_top_mm
request.layout.rear_placement
request.layout.gap_mm
request.layout.drawing_scale_factor
request.layout.candidate_scales[0]
request.sections[0].view_kind
request.sections[0].section_offset_mm
request.animation.center_mm
request.animation.half_extent_mm
request.animation.frame_count
request.output.artifacts[0]
### 500. Phase 22.4 architecture freeze condition
Phase 22.4 may freeze only when:
rules 453-500 are present
all Phase 22.4 architecture contract tests pass
the installed OCP binding exposes:
STEPControl_Reader.SetSystemLengthUnit
STEPControl_Reader.SystemLengthUnit
the recovered frozen adapter-source assumptions remain true,
including:
PolylineVertex2D.point is SheetPoint2D
RenderSheet2D exposes canonical placements
each VectorPlacedView2D preserves exactly eight canonical line-set
sources by identity and order
OrthographicDocument2D exposes metric, render and overlays
the complete regression passes
pip check passes
git diff --check passes
src/orthocore remains unchanged from ortholearn-v4.1-final
Successful completion freezes:
Phase 22.4
Exact Public DTO Graph, Facade and Serialization Contract
FROZEN
Runtime implementation remains the next subphase and must conform
to this frozen contract without modifying v4.1 orthocore.
## Phase 23.1 - Public Orientation Assistance Boundary
### 501. v4.2 is the frozen application baseline
The complete baseline identified by:
`ortholearn-v4.2-final`
is frozen before Phase 23 development begins.
Phase 23 may add new application capability but may not silently
change the semantics of the frozen v4.2 core or Public API v1.
### 502. Frozen v4.2 implementation scopes
Phase 23 must not modify:
`src/orthocore`
or:
`src/ortholearn/api/v1`
Any required evolution of either frozen surface requires an explicit
future architecture version rather than an incidental Phase 23 edit.
### 503. Orientation assistance is a separate public capability
Orientation assistance belongs to a new public namespace:
`ortholearn.orientation.v1`
It does not become an implicit behavior of:
`ortholearn.api.v1.generate_orthographic_projection`
### 504. Projection generation remains deterministic
The frozen Public API v1 projection facade continues to require an
explicit `OrientationSpec`.
It never silently invokes orientation assistance.
### 505. Orientation assistance is advisory
Orientation assistance may propose one or more candidate orientations.
A candidate is never automatically committed as the orientation of a
projection request by the public boundary.
The caller must explicitly select an orientation before invoking the
frozen Public API v1 projection facade.
### 506. No geometry mutation
Orientation analysis may inspect CAD geometry.
It may not rotate, translate, reflect, permute, scale or otherwise
rewrite the imported model.
### 507. Public Model Frame remains authoritative
All candidate orientations refer to the same Public Model Frame defined
by the frozen v4.2 contract.
The Public Model Frame remains the original STEP coordinate reference
after the permitted uniform dimensional normalization to millimetres.
### 508. STEP remains the Phase 23 CAD format
Phase 23 orientation assistance initially accepts the same public STEP
CAD carrier frozen in v4.2.
No second public filesystem-path CAD interface is introduced.
### 509. Portable CAD input remains portable
No public orientation-assistance request may contain a filesystem path,
stream, file handle, OCP object or other process-local CAD carrier.
### 510. No CAD runtime type leakage
No public orientation-assistance result may expose `TopoDS_Shape`,
`TopoDS_Face`, `gp_Pnt`, `gp_Dir`, TeachingFrame, ViewFrame or any other
OCP/OCCT or frozen-core runtime type.
### 511. Orientation assistance owns no projection policy
Orientation assistance does not choose drawing scale, sheet layout,
rear placement, rendering style, approximation policy, section graphic
policy or export format.
Those remain responsibilities of the frozen projection API.
### 512. No accidental orientation defaults
Every degree of freedom introduced by the orientation-assistance
boundary must be classified as exactly one of:
`PUBLIC FIELD`
`PUBLIC ORIENTATION v1 FIXED PROFILE`
`CAD-BOUNDARY-DERIVED`
No runtime, library, environment, topology-iteration or test-fixture
default may become public behavior accidentally.
### 513. Existing orientation core is reused
Phase 23 adapts the frozen orientation-analysis capabilities already
present below the application boundary.
It does not implement a second independent geometric orientation
algorithm in the facade.
The exact frozen-core binding surface is recovered and locked in
Phase 23.2 before runtime implementation.
### 514. Planar and axial orientation remain distinct evidence paths
The existing planar-main-face and axial/coaxial orientation reasoning
remain distinguishable internally.
The Public Orientation API may describe the origin of a suggestion but
must not expose frozen-core implementation objects.
The exact portable result DTO is deferred to Phase 23.2.
### 515. Phase 23.1 freeze condition
Phase 23.1 is frozen only when:
1. rules 501-515 are present in `ARCHITECTURE.md`;
2. architecture contract tests pass;
3. `src/orthocore` is unchanged from `ortholearn-v4.2-final`;
4. `src/ortholearn/api/v1` is unchanged from
   `ortholearn-v4.2-final`;
5. the complete pre-Phase-23 regression suite remains green;
6. `pip check` is clean;
7. `git diff --check` is clean.
## Phase 23.3 - Public Orientation v1 Semantic Contract
### 516. Phase 23.2 recovery is authoritative
The frozen v4.2 core contains two materially different
orientation paths.
The planar path is selection-driven:
selected planar face
→ exact oriented plane normal
→ approximate UP
→ snap_up_reference
→ OrientationReference
→ TeachingFrame.
The axial path contains automatic shape-level geometric
evidence extraction, grouping and ranking.
Phase 23 public semantics must preserve this distinction.
### 517. No automatic planar main-face claim
Public Orientation v1 does not claim to automatically
discover, rank or select a principal planar face.
The Phase 23.1 term `planar-main-face` denotes the planar
face chosen as the didactic reference by the application
or user.
No planar score, planar rank or implicit largest-face rule
is introduced.
### 518. Planar face selection belongs to the application bridge
The mechanism by which an interactive application lets the
user select a CAD face is outside the Orientation v1
semantic boundary.
Orientation v1 receives the exact portable geometric normal
of the selected planar reference.
No `TopoDS_Face` crosses the public boundary.
The exact interactive selection bridge is deferred to
Phase 24.
### 519. Public PlanarNormalSense
Public Orientation v1 defines exactly:
`PlanarNormalSense.AS_PROVIDED`
`PlanarNormalSense.OPPOSITE`
The choice is explicit.
No adapter may silently reverse the supplied normal.
### 520. Public PlanarOrientationRequest
The exact planar request fields are:
`api_version`
`view_origin_mm`
`face_normal`
`normal_sense`
`approximate_up_reference`
`view_origin_mm` uses the frozen Public Model Frame in
millimetres.
The two direction fields are dimensionless.
### 521. Planar request validation
`api_version` must be exactly `v1`.
`face_normal` must contain exactly three finite components
and must be non-zero.
`approximate_up_reference` must contain exactly three finite
components and must be non-zero.
After application of `normal_sense`, the approximate UP
direction must not be parallel to the selected front normal.
No client normalization is required.
### 522. Public planar completion facade
The public planar completion entry point is exactly:
`resolve_planar_orientation(request: PlanarOrientationRequest) -> OrientationSpec`
where `OrientationSpec` is the frozen type from
`ortholearn.api.v1`.
### 523. Frozen planar mathematical path
The planar facade performs no independent geometric
orientation algorithm.
It maps the explicitly chosen normal sense and delegates
the exact FRONT/UP snapping to frozen:
`snap_up_reference(front_normal, approximate_up_reference)`.
The resulting frozen `OrientationReference` is translated
directly to the public `OrientationSpec`.
### 524. Planar normal orientation is explicit
The recovered `plane_from_planar_face` behavior treats the
OCCT face orientation as meaningful and a reversed face
reverses the returned normal.
Orientation v1 therefore does not reinterpret a supplied
face normal as an unoriented direction.
Any desired reversal is expressed only through
`PlanarNormalSense`.
### 525. No public topology identifier in Phase 23
Public Orientation v1 defines no face index, OCCT topology
index, hash-code-based face identifier or topology
exploration ordinal.
OCCT exploration order must not become a persistent public
face identity.
### 526. Public axial analysis facade
The public automatic axial-analysis entry point is exactly:
`analyze_axial_orientation(cad_input: CadInput) -> AxialOrientationAnalysis`
where `CadInput` is the frozen portable v4.2 Public API v1
CAD carrier.
### 527. Exact frozen axial evidence pipeline
Axial analysis uses the frozen sequence:
`axis_candidates_from_shape`
→ `group_coaxial_axis_candidates`
→ `rank_coaxial_axis_groups`
→ `coaxial_representative_axis_from_group`
for every ranked entry exposed publicly.
The public facade does not implement an independent
symmetry detector or alternate ranking algorithm.
### 528. STEP boundary reuse
Axial Orientation v1 uses the exact frozen v4.2 STEP
boundary behavior.
STEP transfer is normalized to millimetres before geometry
analysis and no second unit conversion is applied.
The v4.3 orientation implementation must reuse the frozen
STEP boundary behavior rather than introducing a
differently configured STEP reader.
### 529. No axial evidence is a valid analysis result
If the frozen axial extractor finds no supported
cylindrical, conical or toroidal axial evidence, analysis
succeeds with:
`levels = ()`
Absence of axial evidence is not a CAD import failure and
is not an orientation-processing exception.
### 530. Public Axis3Mm
The portable public axis representation is:
`Axis3Mm`
with exact fields:
`origin_mm`
`direction`
`origin_mm` is a `Point3Mm` in the Public Model Frame.
`direction` is a dimensionless `Vector3`.
No `Axis3D`, `gp_Ax1` or other runtime type is exposed.
### 531. Public axial evidence kind
Public Orientation v1 defines exactly:
`AxialEvidenceKind.CYLINDER`
`AxialEvidenceKind.CONE`
`AxialEvidenceKind.TORUS`
These map explicitly to the frozen `AxisCandidateSource`
values and never rely on enum iteration order.
### 532. Public AxialEvidenceSummary
Each representative axial candidate contains an immutable
evidence summary with exact fields:
`kind`
`face_count`
`face_area_mm2`
Evidence summaries are emitted in canonical public order:
`CYLINDER`
`CONE`
`TORUS`
Kinds with zero contributing faces are omitted.
### 533. Public AxialOrientationCandidate
The exact candidate fields are:
`axis`
`axial_support_area_mm2`
`axial_support_fraction`
`evidence`
There is no generic `score` field.
The representative public axis is copied from frozen
`coaxial_representative_axis_from_group`.
### 534. Public AxialRankingLevel
The exact ranking-level fields are:
`level_index`
`level_anchor`
`candidates`
`level_index` is zero-based in public descending ranking
order.
`level_anchor` is the frozen axial support fraction anchor.
### 535. Public AxialOrientationAnalysis
The exact analysis fields are:
`api_version`
`levels`
`api_version` is exactly `v1`.
`levels` is an immutable tuple.
### 536. Frozen ranking is authoritative
Relative axial ranking is determined exclusively by frozen
`rank_coaxial_axis_groups`.
Orientation v1 may adapt and canonically order equal-level
entries but may not recompute, perturb or replace the
support fractions or level membership.
### 537. Axial ties remain ties
All entries placed by the frozen core in the same
`AxialSupportRankingLevel` remain in one public
`AxialRankingLevel`.
Orientation v1 never chooses one member of a tied level as
the preferred axis.
The first public candidate is not semantically equivalent
to an automatic selection.
### 538. Deterministic order inside tied axial levels
Because frozen same-level entry order has no ranking
semantics, the public adapter establishes deterministic
wire order after representative-axis construction.
Within one level candidates are ordered lexicographically
by:
1. canonical representative axis direction `(x, y, z)`;
2. representative axis origin `(x_mm, y_mm, z_mm)`;
3. canonical evidence summary.
Negative numerical zero is normalized to positive zero for
this ordering key.
No rounding or tolerance-based re-ranking is performed.
### 539. Candidate order is presentation order only
The canonical order defined by Rule 538 provides portable
deterministic serialization.
It does not create additional geometric preference inside
a frozen ranking tie.
### 540. No invented generic confidence
Orientation v1 exposes frozen axial support area and support
fraction.
It does not manufacture a generic confidence percentage,
probability, AI score or planar/axial combined score.
### 541. Distinct public alignment types
Public Orientation v1 defines two distinct enum types:
`AxisAlignment.X | Y | Z`
and:
`AngularAlignment.X | Y | Z`
They remain distinct even though their wire values use the
same axis letters.
This preserves the frozen distinction between the
principal-axis didactic role and the angular-reference
didactic role.
### 542. Public ResolvedReferenceSense
Final orientation completion uses exactly:
`ResolvedReferenceSense.POSITIVE`
`ResolvedReferenceSense.NEGATIVE`
There is no `UNRESOLVED` value in a final public completion
request.
An unresolved sense remains an application/user decision
and cannot silently reach final `OrientationSpec`
construction.
### 543. Public AxialOrientationRequest
The exact axial completion request fields are:
`api_version`
`view_origin_mm`
`axis`
`axis_alignment`
`axis_sense`
`angular_alignment`
`angular_sense`
`approximate_angular_direction`
The `axis` may be copied directly from a public axial
analysis candidate.
### 544. Axial completion request constraints
`api_version` must be exactly `v1`.
`axis.direction` must be finite and unit length according
to the frozen geometric tolerance contract.
`axis_alignment` and `angular_alignment` must denote
different TeachingFrame axes.
Both senses must be resolved.
`approximate_angular_direction` must contain three finite
components, must be non-zero and must not be parallel to
the representative axis.
### 545. Public axial completion facade
The public axial completion entry point is exactly:
`resolve_axial_orientation(request: AxialOrientationRequest) -> OrientationSpec`
The frozen mathematical sequence is:
`snap_angular_direction`
→ `resolve_teaching_axis_references`
→ `complete_teaching_frame_axes`
→ `canonical_references_from_resolved_axes`
→ public `OrientationSpec`.
No second TeachingFrame construction convention is
introduced.
### 546. No implicit symmetric angular completion
Public Orientation v1 does not silently use
`complete_symmetric_axis_orientation` to turn an
angularly-underdetermined axial candidate into a final
projection orientation.
A numerically convenient ModelFrame-derived angular
completion must not become a hidden didactic orientation.
For a final `OrientationSpec`, the caller must explicitly
provide the angular reference required by Rule 543.
### 547. Direct compatibility with frozen projection API
Both:
`resolve_planar_orientation(...)`
and:
`resolve_axial_orientation(...)`
return the exact frozen:
`ortholearn.api.v1.OrientationSpec`.
The result can therefore be inserted directly into an
`OrthographicRequest` without geometry conversion,
coordinate transformation or reinterpretation.
Orientation assistance remains advisory until the caller
explicitly uses that `OrientationSpec` in the frozen
projection facade.
### 548. Phase 23.3 freeze condition
Phase 23.3 is frozen only when:
1. rules 516-548 are present in `ARCHITECTURE.md`;
2. architecture contract tests pass;
3. `src/orthocore` is unchanged from
   `ortholearn-v4.2-final`;
4. `src/ortholearn/api/v1` is unchanged from
   `ortholearn-v4.2-final`;
5. no Phase 23 runtime implementation has yet modified
   either frozen scope;
6. the complete regression suite remains green;
7. `pip check` is clean;
8. `git diff --check` is clean.
## Phase 23.4 - Public Orientation v1 DTO, Wire and Error Contract
### 549. Public namespace
The orientation-assistance public namespace is exactly:
`ortholearn.orientation.v1`
No orientation-assistance DTO is added to the frozen
`ortholearn.api.v1` namespace.
### 550. Frozen Public API primitives are reused
Public Orientation v1 reuses these exact frozen
`ortholearn.api.v1` types:
`CadInput`
`Point3Mm`
`Vector3`
`OrientationSpec`
It does not define structurally equivalent duplicate
versions of those types.
### 551. Public Orientation v1 enums
The exact public enum types and wire values are:
`PlanarNormalSense.AS_PROVIDED = "AS_PROVIDED"`
`PlanarNormalSense.OPPOSITE = "OPPOSITE"`
`AxialEvidenceKind.CYLINDER = "CYLINDER"`
`AxialEvidenceKind.CONE = "CONE"`
`AxialEvidenceKind.TORUS = "TORUS"`
`AxisAlignment.X = "X"`
`AxisAlignment.Y = "Y"`
`AxisAlignment.Z = "Z"`
`AngularAlignment.X = "X"`
`AngularAlignment.Y = "Y"`
`AngularAlignment.Z = "Z"`
`ResolvedReferenceSense.POSITIVE = "POSITIVE"`
`ResolvedReferenceSense.NEGATIVE = "NEGATIVE"`
The two alignment enum types remain distinct.
### 552. Canonical public enum orders
Where array or deterministic-order semantics require an
explicit order, Public Orientation v1 uses:
Planar normal sense:
`AS_PROVIDED`
`OPPOSITE`
Axial evidence:
`CYLINDER`
`CONE`
`TORUS`
Axis alignment:
`X`
`Y`
`Z`
Angular alignment:
`X`
`Y`
`Z`
Reference sense:
`POSITIVE`
`NEGATIVE`
No public order is derived from iteration over frozen-core
enums.
### 553. Immutable DTO convention
All Public Orientation v1 DTOs are immutable value objects.
Sequence fields use tuples.
Public DTOs contain only portable scalar values, public
enums, reused frozen public DTOs, or other Public
Orientation v1 DTOs.
### 554. PlanarOrientationRequest exact schema
`PlanarOrientationRequest` has exactly:
`api_version`
`view_origin_mm`
`face_normal`
`normal_sense`
`approximate_up_reference`
with types respectively:
`str`
`Point3Mm`
`Vector3`
`PlanarNormalSense`
`Vector3`
### 555. Axis3Mm exact schema
`Axis3Mm` has exactly:
`origin_mm`
`direction`
with types:
`Point3Mm`
`Vector3`
### 556. AxialEvidenceSummary exact schema
`AxialEvidenceSummary` has exactly:
`kind`
`face_count`
`face_area_mm2`
with types:
`AxialEvidenceKind`
`int`
`float`
### 557. AxialOrientationCandidate exact schema
`AxialOrientationCandidate` has exactly:
`axis`
`axial_support_area_mm2`
`axial_support_fraction`
`evidence`
with types:
`Axis3Mm`
`float`
`float`
`tuple[AxialEvidenceSummary, ...]`
### 558. AxialRankingLevel exact schema
`AxialRankingLevel` has exactly:
`level_index`
`level_anchor`
`candidates`
with types:
`int`
`float`
`tuple[AxialOrientationCandidate, ...]`
### 559. AxialOrientationAnalysis exact schema
`AxialOrientationAnalysis` has exactly:
`api_version`
`levels`
with types:
`str`
`tuple[AxialRankingLevel, ...]`
### 560. AxialOrientationRequest exact schema
`AxialOrientationRequest` has exactly:
`api_version`
`view_origin_mm`
`axis`
`axis_alignment`
`axis_sense`
`angular_alignment`
`angular_sense`
`approximate_angular_direction`
with types:
`str`
`Point3Mm`
`Axis3Mm`
`AxisAlignment`
`ResolvedReferenceSense`
`AngularAlignment`
`ResolvedReferenceSense`
`Vector3`
### 561. DTO constructor failure boundary
Public Orientation v1 DTO constructors may raise
`TypeError` or `ValueError` for invalid constructor input.
That constructor behavior is outside the orientation facade
failure contract.
Once a public facade is invoked, failures from that facade
are exposed exclusively as `OrientationApiError`.
### 562. Finite portable numeric universe
Every public floating-point value produced or accepted by
Orientation v1 must be finite.
NaN, positive infinity and negative infinity are not valid
wire values.
Boolean values are rejected where a numeric integer or
floating-point quantity is required.
### 563. Axis3Mm validation
`Axis3Mm.origin_mm` must contain finite millimetre
coordinates.
`Axis3Mm.direction` must contain finite components and must
be unit length according to the frozen core geometric
tolerance required by `Axis3D`.
Orientation v1 does not silently normalize a public
`Axis3Mm.direction`.
### 564. AxialEvidenceSummary validation
`face_count` must be an integer greater than or equal to
one and boolean values are rejected.
`face_area_mm2` must be finite and strictly positive.
### 565. Candidate numeric validation
`axial_support_area_mm2` must be finite and strictly
positive.
`axial_support_fraction` must be finite and satisfy:
`0 < axial_support_fraction <= 1`
No public adapter clamps an invalid value into that range.
### 566. Evidence tuple normalization
An `AxialOrientationCandidate.evidence` tuple must:
1. be non-empty;
2. contain no duplicate `AxialEvidenceKind`;
3. be stored in canonical public evidence order
   `CYLINDER`, `CONE`, `TORUS`;
4. contain only evidence kinds actually represented in the
   frozen group.
### 567. Evidence counts and areas are derived
For each frozen coaxial group and each evidence kind:
`face_count`
is the exact number of contributing `AxisCandidate`
instances of that source kind.
`face_area_mm2`
is the exact sum of their frozen `face_area` values after
the STEP boundary has normalized the model to millimetres.
No second area computation is performed by the public
adapter.
### 568. Candidate support values are copied
`axial_support_area_mm2` is copied from frozen
`AxialSupportRankingEntry.axial_support_area`.
`axial_support_fraction` is copied from frozen
`AxialSupportRankingEntry.axial_support_fraction`.
The adapter does not recompute either value.
### 569. Ranking-level validation
`level_index` must be an integer greater than or equal to
zero and boolean values are rejected.
`level_anchor` must be finite and satisfy:
`0 < level_anchor <= 1`
`candidates` must be non-empty.
### 570. Analysis-level normalization
`AxialOrientationAnalysis.api_version` is exactly `v1`.
`levels` is stored in ascending `level_index` order.
The indices must be contiguous starting at zero.
The empty tuple is valid and represents successful analysis
with no axial evidence.
### 571. Candidate deterministic tie order
Within each public `AxialRankingLevel`, candidates are
stored in the deterministic presentation order defined by
Rule 538.
That order does not alter frozen ranking semantics.
### 572. Planar request version and primitive validation
`PlanarOrientationRequest.api_version` is exactly `v1`.
`view_origin_mm` must be finite.
`face_normal` and `approximate_up_reference` must be finite
non-zero vectors.
The public constructor does not require either vector to be
pre-normalized.
### 573. Planar request geometric validation
After applying `normal_sense`, the front normal and
approximate UP reference must not be parallel according to
the frozen snapping contract.
The public facade delegates exact snapping behavior to the
frozen core rather than implementing a second tolerance.
### 574. Axial request validation
`AxialOrientationRequest.api_version` is exactly `v1`.
`view_origin_mm` must be finite.
`axis` must satisfy Rule 563.
`axis_alignment` and `angular_alignment` must represent
different TeachingFrame axes.
`approximate_angular_direction` must contain finite,
non-zero components.
Exact orthogonal snapping and parallel rejection are
delegated to frozen `snap_angular_direction`.
### 575. No unresolved public final sense
`AxialOrientationRequest` contains
`ResolvedReferenceSense`, not the frozen
`ReferenceSense.UNRESOLVED`.
A caller must make both sign decisions before invoking the
final axial orientation resolver.
### 576. Portable wire function
Public Orientation v1 exposes:
`to_wire(value)`
for supported Orientation v1 DTO values.
The result contains only:
JSON object keys as strings;
JSON arrays;
strings;
finite numbers;
booleans only where the schema explicitly contains a
boolean field;
and null only where the schema explicitly permits null.
No Orientation v1 schema defined in Phase 23.4 permits a
null field.
### 577. Enum wire representation
Every Public Orientation v1 enum is serialized using its
explicit string value from Rule 551.
Enum names, ordinal positions and frozen-core enum values
are not used as implicit wire semantics.
### 578. Reused primitive wire representation
Reused frozen public primitives retain their frozen v4.2
wire representation.
In particular:
`Point3Mm` serializes using:
`x_mm`
`y_mm`
`z_mm`
and `Vector3` serializes using:
`x`
`y`
`z`
Orientation v1 does not define alternate coordinate keys.
### 579. Planar request wire schema
`PlanarOrientationRequest` serializes exactly as:
`api_version`
`view_origin_mm`
`face_normal`
`normal_sense`
`approximate_up_reference`
No additional discriminator field is added.
### 580. Axial analysis wire schemas
`Axis3Mm` serializes exactly as:
`origin_mm`
`direction`
`AxialEvidenceSummary` serializes exactly as:
`kind`
`face_count`
`face_area_mm2`
`AxialOrientationCandidate` serializes exactly as:
`axis`
`axial_support_area_mm2`
`axial_support_fraction`
`evidence`
`AxialRankingLevel` serializes exactly as:
`level_index`
`level_anchor`
`candidates`
`AxialOrientationAnalysis` serializes exactly as:
`api_version`
`levels`
Array order is semantically significant where specified by
Rules 552, 566, 570 and 571.
### 581. Axial request wire schema
`AxialOrientationRequest` serializes exactly as:
`api_version`
`view_origin_mm`
`axis`
`axis_alignment`
`axis_sense`
`angular_alignment`
`angular_sense`
`approximate_angular_direction`
No hidden angular-state field is exposed.
### 582. Orientation error codes
Public Orientation v1 defines exactly these
`OrientationErrorCode` values:
`INVALID_API_VERSION`
`INVALID_PLANAR_REQUEST`
`INVALID_AXIAL_REQUEST`
`INVALID_CAD_INPUT`
`UNSUPPORTED_CAD_FORMAT`
`CAD_IMPORT_FAILED`
`ANALYSIS_FAILED`
`RESOLUTION_FAILED`
### 583. OrientationError exact schema
The immutable serializable `OrientationError` has exactly:
`api_version`
`code`
`message`
`field_path`
`api_version` is `v1`.
`code` is `OrientationErrorCode`.
`message` is a non-empty string.
`field_path` is either null or a public field path.
### 584. OrientationApiError exact public exception
The only public exception raised by an Orientation v1
facade after invocation is:
`OrientationApiError`
It exposes exactly one public payload attribute:
`.error`
whose value is `OrientationError`.
No OCP, frozen-core or private adapter exception crosses the
facade boundary.
### 585. Error field-path grammar and mappings
Orientation v1 uses the same portable field-path grammar as
the frozen projection API:
`segment ("." segment | "[" index "]")*`
The only roots are:
`request`
`cad_input`
Required facade mappings are:
wrong planar request root
→ `INVALID_PLANAR_REQUEST`, `request`
wrong axial request root
→ `INVALID_AXIAL_REQUEST`, `request`
wrong axial-analysis CAD root
→ `INVALID_CAD_INPUT`, `cad_input`
unsupported CAD format
→ `UNSUPPORTED_CAD_FORMAT`, `cad_input.format`
STEP decoding/read/transfer failure
→ `CAD_IMPORT_FAILED`, `cad_input.content_base64`
unexpected frozen axial-analysis failure
→ `ANALYSIS_FAILED`
unexpected planar or axial completion failure
→ `RESOLUTION_FAILED`
Constructor-time DTO validation failures remain governed by
Rule 561.
### 586. Phase 23.4 freeze condition
Phase 23.4 is frozen only when:
1. rules 549-586 are present in `ARCHITECTURE.md`;
2. DTO/wire/error architecture contract tests pass;
3. `src/orthocore` remains unchanged from
   `ortholearn-v4.2-final`;
4. `src/ortholearn/api/v1` remains unchanged from
   `ortholearn-v4.2-final`;
5. no Orientation v1 runtime implementation has yet been
   required to modify either frozen scope;
6. the complete regression suite remains green;
7. `pip check` is clean;
8. `git diff --check` is clean.
## Phase 23.6 - Public Orientation v1 Final Audit and v4.3 Freeze
### 587. v4.3 architectural identity
Architecture v4.3 adds Public Orientation v1 on top of the
complete frozen baseline identified by:
`ortholearn-v4.2-final`
The projection API and geometric core from that baseline
remain semantically unchanged.
### 588. Frozen v4.2 scopes remain immutable
Architecture v4.3 must not modify:
`src/orthocore`
or:
`src/ortholearn/api/v1`
relative to `ortholearn-v4.2-final`.
All new runtime behavior belongs under:
`src/ortholearn/orientation/v1`.
### 589. Exact Public Orientation v1 export surface
`ortholearn.orientation.v1.__all__` contains exactly:
`analyze_axial_orientation`
`AngularAlignment`
`AxialEvidenceKind`
`AxialEvidenceSummary`
`AxialOrientationAnalysis`
`AxialOrientationCandidate`
`AxialOrientationRequest`
`AxialRankingLevel`
`Axis3Mm`
`AxisAlignment`
`CadInput`
`OrientationApiError`
`OrientationError`
`OrientationErrorCode`
`OrientationSpec`
`PlanarNormalSense`
`PlanarOrientationRequest`
`Point3Mm`
`ResolvedReferenceSense`
`Vector3`
`resolve_axial_orientation`
`resolve_planar_orientation`
`to_wire`
No OCP or orthocore runtime object belongs to this public
export surface.
### 590. Exact public facade signatures
The exact public facade signatures are:
`analyze_axial_orientation(cad_input: CadInput) -> AxialOrientationAnalysis`
`resolve_planar_orientation(request: PlanarOrientationRequest) -> OrientationSpec`
`resolve_axial_orientation(request: AxialOrientationRequest) -> OrientationSpec`
### 591. Planar completion remains explicitly selection-driven
Architecture v4.3 performs no automatic planar main-face
selection.
The application or caller supplies the portable normal of
the selected planar reference and explicitly chooses
`PlanarNormalSense`.
No OCCT face identity, topology ordinal or hidden planar
ranking enters Public Orientation v1.
### 592. Axial analysis remains advisory
`analyze_axial_orientation` exposes frozen geometric
evidence, frozen ranking levels and deterministic public
presentation order.
It never commits a candidate as the TeachingFrame axis.
A caller or application must explicitly choose a public
candidate before final orientation resolution.
### 593. Axial completion remains fully explicit
Final axial completion requires explicit:
`AxisAlignment`
`ResolvedReferenceSense` for the selected axis;
`AngularAlignment`
`ResolvedReferenceSense` for the angular reference;
and:
`approximate_angular_direction`.
No unresolved sense and no hidden symmetric angular
completion can silently produce the final
`OrientationSpec`.
### 594. Frozen STEP boundary is reused exactly
Axial CAD analysis reuses:
`ortholearn.api.v1._step_adapter.import_step_shape`
without modifying that frozen module.
The frozen boundary performs strict canonical Base64
decoding, temporary `.step` import through a fresh
`STEPControl_Reader`, requires successful transfer and
sets the STEP system length unit to exactly `1.0` mm.
The returned carrier is the imported shape itself.
Public Orientation v1 performs no second STEP read and no
second dimensional conversion.
### 595. Public Model Frame is preserved
All Public Orientation v1 coordinates refer to the same
Public Model Frame frozen by v4.2.
Point coordinates are expressed in millimetres.
Direction vectors are dimensionless.
Orientation assistance does not rotate, translate,
reflect, permute or rewrite the imported model.
### 596. No runtime-type leakage
No public request, analysis result, candidate, error or
facade result exposes:
`TopoDS_Shape`
`TopoDS_Face`
`gp_Pnt`
`gp_Dir`
`Axis3D`
`TeachingFrame`
`ViewFrame`
or another OCP/orthocore process-local runtime type.
### 597. Deterministic portable data remains non-preferential
Frozen axial ranking-level membership is authoritative.
Canonical ordering inside tied public levels exists only
for deterministic portable serialization.
That ordering does not create a geometric preference or
automatic candidate selection.
### 598. Public error boundary is closed
After facade invocation, failures cross the Public
Orientation v1 boundary exclusively as:
`OrientationApiError`
carrying:
`OrientationError`.
Private OCP, frozen-core, STEP-boundary and adapter
exceptions must not escape a public facade.
### 599. Required end-to-end acceptance chain
Architecture v4.3 acceptance verifies at least:
1. a real STEP axial model can pass through
   `analyze_axial_orientation`;
2. a public axial candidate can be explicitly selected;
3. that candidate can pass through
   `resolve_axial_orientation`;
4. the resulting exact frozen `OrientationSpec` can feed
   `generate_orthographic_projection`;
5. six orthographic views are produced;
6. a planar completion can likewise feed the frozen
   projection facade;
7. analysis alone does not return or commit an
   `OrientationSpec`.
### 600. Architecture v4.3 final freeze condition
Architecture v4.3 is final only when:
1. rules 587-600 are present;
2. the Phase 23.6 final architecture contract passes;
3. all Phase 23 architecture/runtime/end-to-end tests pass;
4. the complete repository regression suite passes;
5. `src/orthocore` is unchanged from
   `ortholearn-v4.2-final`;
6. `src/ortholearn/api/v1` is unchanged from
   `ortholearn-v4.2-final`;
7. `pip check` is clean;
8. `git diff --check` is clean;
9. the working tree is clean after the final commit;
10. the annotated tag `ortholearn-v4.3-final` resolves to
    that clean final commit.
No requirement for a full desktop GUI is introduced by
Architecture v4.3.
## Phase 24.1 - Application Orchestration Boundary
### 601. v4.3 frozen baseline
Phase 24 develops on top of the complete frozen baseline:
`ortholearn-v4.3-final`
Architecture v4.4 may add application orchestration but may
not silently reopen semantics frozen by v4.3.
### 602. Separate application namespace
Public application orchestration belongs under:
`ortholearn.application.v1`
It does not extend or mutate:
`ortholearn.api.v1`
or:
`ortholearn.orientation.v1`.
### 603. Frozen scopes
Phase 24 must not modify, relative to
`ortholearn-v4.3-final`:
`src/orthocore`
`src/ortholearn/api/v1`
`src/ortholearn/orientation/v1`
The application layer may only depend on those frozen
surfaces.
### 604. Application-layer responsibility
The application layer coordinates already-frozen public
operations.
Its responsibility is limited to:
1. accepting an explicit planar or axial orientation
   commitment;
2. resolving that commitment through Public Orientation v1;
3. constructing the frozen Public API v1
   `OrthographicRequest`;
4. invoking `generate_orthographic_projection`.
It owns no geometric orientation, HLR, layout, section,
animation or export algorithm.
### 605. No hidden workflow mode
Planar and axial generation are separate explicit public
operations.
The application layer does not infer whether a model should
use the planar or axial path.
No model property, face count, axial evidence score,
filename or CAD metadata silently chooses that path.
### 606. Planar application path
The planar application path receives an explicit
`PlanarOrientationRequest`.
That request already contains the caller-selected portable
planar normal, explicit `PlanarNormalSense` and approximate
UP reference.
The application layer delegates orientation resolution
exclusively to:
`resolve_planar_orientation`.
### 607. Axial application path
The axial application path receives an explicit
`AxialOrientationRequest`.
The selected public `Axis3Mm` must already have been chosen
by the caller or application from available evidence.
The application layer delegates final orientation
resolution exclusively to:
`resolve_axial_orientation`.
### 608. Axial analysis never commits projection
`analyze_axial_orientation` remains an advisory Public
Orientation v1 operation.
Application orchestration must never transform the first,
highest-ranked or otherwise conveniently ordered axial
candidate into a projection without an explicit caller
selection.
Analysis and commitment remain separate operations.
### 609. Explicit commitment semantics
Calling the final planar generation operation constitutes
an explicit planar commitment.
Calling the final axial generation operation constitutes
an explicit axial commitment.
Architecture v4.4 introduces no implicit `confirmed=True`,
default-selected candidate or automatic confirmation
state.
The operation chosen by the caller is itself the explicit
commitment.
### 610. Projection execution settings
Application orchestration must not redefine projection
policy.
A portable application execution specification carries
only the frozen Public API v1 projection settings:
`layout`
`sections`
`animation`
`output`
These values are passed unchanged into a newly constructed
frozen `OrthographicRequest`.
### 611. Fresh frozen projection request
After orientation resolution, the application layer
constructs a fresh:
`OrthographicRequest`
with:
`api_version = "v1"`
the resolved frozen `OrientationSpec`
and the exact caller-supplied:
`layout`
`sections`
`animation`
`output`.
The application layer does not modify those projection
settings.
### 612. Same portable CAD resource
The final application operation receives the same portable
`CadInput` contract frozen by Public API v1.
It does not expose a filesystem path, open stream, OCP
shape or process-local CAD carrier.
No transformed CAD surrogate replaces the caller's
`CadInput` before invoking the frozen projection facade.
### 613. No model mutation
Application orchestration does not rotate, translate,
reflect, scale, heal, simplify, tessellate or otherwise
rewrite the imported CAD model.
Orientation remains a coordinate-frame interpretation,
not a model transformation.
### 614. Planar face-selection bridge boundary
Physical or graphical selection of a planar CAD face is an
application/UI concern, not a Public Orientation v1
concern.
An internal application bridge may receive a selected
`TopoDS_Face` from a local selection mechanism.
That OCP object must never cross the public
`ortholearn.application.v1` boundary.
### 615. Portable result of planar selection
When an internal selected-face bridge is used, the exact
oriented plane normal is derived using the frozen:
`plane_from_planar_face`
semantics.
The bridge immediately converts that information into
portable numeric data suitable for
`PlanarOrientationRequest`.
It does not rank planar faces and does not reverse the
normal silently.
### 616. No planar/axial fallback
Failure of the planar path does not automatically invoke
the axial path.
Failure or absence of axial evidence does not
automatically invoke the planar path.
Changing orientation strategy requires a new explicit
caller/application decision.
### 617. Closed application error boundary
The final public application facade must expose one
application-level error boundary.
`OrientationApiError`, `OrthoLearnApiError`, OCP exceptions
and internal adapter exceptions must not escape from a
public application generation operation.
The exact application error DTO, codes and field-path
mapping are frozen separately before runtime
implementation.
### 618. Portable public application surface
Public application requests and results contain only
portable Python values, enums and frozen public DTOs.
No public application field contains an OCP or orthocore
runtime type.
Application orchestration remains serializable without
requiring a live CAD kernel object in the caller.
### 619. Required Phase 24 end-to-end behavior
Final Phase 24 acceptance must verify both explicit chains:
Planar:
`CadInput`
→ explicit `PlanarOrientationRequest`
→ `resolve_planar_orientation`
→ frozen `OrientationSpec`
→ fresh frozen `OrthographicRequest`
→ `generate_orthographic_projection`.
Axial:
`CadInput`
→ advisory `AxialOrientationAnalysis`
→ explicit candidate selection
→ explicit `AxialOrientationRequest`
→ `resolve_axial_orientation`
→ frozen `OrientationSpec`
→ fresh frozen `OrthographicRequest`
→ `generate_orthographic_projection`.
Neither chain may contain hidden candidate or mode
selection.
### 620. Phase 24.1 freeze condition
Phase 24.1 is frozen only when:
1. rules 601-620 are present;
2. its architecture contract passes;
3. `src/orthocore` is unchanged from
   `ortholearn-v4.3-final`;
4. `src/ortholearn/api/v1` is unchanged from
   `ortholearn-v4.3-final`;
5. `src/ortholearn/orientation/v1` is unchanged from
   `ortholearn-v4.3-final`;
6. the complete repository regression passes;
7. `pip check` is clean;
8. `git diff --check` is clean.
No application runtime implementation is frozen by
Phase 24.1.
## Phase 24.2 - Application DTO, Wire and Error Contract
### 621. Public application v1 type ownership
Public application DTOs, enums, errors, serialization and
facades belong exclusively to:
`ortholearn.application.v1`
They do not add fields or symbols to either frozen:
`ortholearn.api.v1`
or:
`ortholearn.orientation.v1`.
### 622. Frozen public types are reused exactly
Application v1 reuses the exact frozen public types:
`CadInput`
`FixedScaleLayout`
`FitToSheetLayout`
`SectionRequest`
`AnimationSpec`
`OutputSpec`
`OrthographicRequest`
`OrthoLearnResult`
`PlanarOrientationRequest`
`AxialOrientationRequest`
`OrientationSpec`
No application duplicate of those types is permitted.
### 623. Application DTO immutability
Application v1 value DTOs are immutable.
Sequence-valued public application fields use tuples.
They contain only portable values, application enums and
reused frozen public DTOs.
No OCP or orthocore runtime object is a public application
DTO field.
### 624. ProjectionExecutionSpec exact schema
The exact Public Application v1 projection execution DTO is:
`ProjectionExecutionSpec`
with exactly these fields:
`layout`
`sections`
`animation`
`output`
Their exact types are:
`layout: FixedScaleLayout | FitToSheetLayout`
`sections: tuple[SectionRequest, ...]`
`animation: AnimationSpec`
`output: OutputSpec`
### 625. ProjectionExecutionSpec validation
`ProjectionExecutionSpec.layout` must be exactly one of the
two frozen Public API v1 layout DTO families:
`FixedScaleLayout`
or:
`FitToSheetLayout`.
`sections` must be a tuple containing only frozen
`SectionRequest` values.
`animation` must be the frozen `AnimationSpec`.
`output` must be the frozen `OutputSpec`.
Application v1 does not reinterpret or repair any embedded
projection setting.
### 626. PlanarProjectionRequest exact schema
The exact planar application request is:
`PlanarProjectionRequest`
with exactly:
`api_version: str`
`orientation: PlanarOrientationRequest`
`execution: ProjectionExecutionSpec`
The request contains no CAD topology object and no selected
face identity.
### 627. AxialProjectionRequest exact schema
The exact axial application request is:
`AxialProjectionRequest`
with exactly:
`api_version: str`
`orientation: AxialOrientationRequest`
`execution: ProjectionExecutionSpec`
The request contains no automatic candidate selector,
ranking threshold, confidence threshold or candidate index.
### 628. Application API version
Both final application requests require exactly:
`api_version = "v1"`
No other application API version is accepted by v1.
The frozen downstream `OrthographicRequest` constructed by
the application layer also uses exactly:
`api_version = "v1"`.
### 629. Constructor failure boundary
Application DTO constructors may raise ordinary
`TypeError` or `ValueError` when called directly with
invalid constructor values.
Those constructor failures occur outside the public
application facade error contract.
Once a public application generation facade has been
invoked, failure is exclusively represented through
`ApplicationApiError`.
### 630. Exact final application facade signatures
The exact final public application facade signatures are:
`generate_planar_projection(cad_input: CadInput, request: PlanarProjectionRequest) -> OrthoLearnResult`
`generate_axial_projection(cad_input: CadInput, request: AxialProjectionRequest) -> OrthoLearnResult`
There is no generic auto-orienting generation facade in
Application v1.
### 631. Exact planar orchestration sequence
`generate_planar_projection` performs exactly this
high-level sequence:
1. validate the public application facade roots;
2. call `resolve_planar_orientation` with exactly
   `request.orientation`;
3. construct one fresh frozen `OrthographicRequest`;
4. invoke `generate_orthographic_projection` with the
   original `cad_input` and that fresh request;
5. return the exact frozen `OrthoLearnResult`.
It performs no independent geometric orientation work.
### 632. Exact axial orchestration sequence
`generate_axial_projection` performs exactly this
high-level sequence:
1. validate the public application facade roots;
2. call `resolve_axial_orientation` with exactly
   `request.orientation`;
3. construct one fresh frozen `OrthographicRequest`;
4. invoke `generate_orthographic_projection` with the
   original `cad_input` and that fresh request;
5. return the exact frozen `OrthoLearnResult`.
It performs no independent geometric orientation work.
### 633. Final axial generation never performs analysis
`generate_axial_projection` must not invoke:
`analyze_axial_orientation`.
It receives an `AxialOrientationRequest` that already
contains the explicitly selected public axis and all
resolved orientation degrees of freedom.
Therefore candidate analysis and candidate commitment
remain separate public operations.
### 634. Fresh OrthographicRequest construction
Both final application facades construct exactly one fresh
frozen:
`OrthographicRequest`
whose fields are:
`api_version = "v1"`
`orientation = resolved_orientation`
`layout = request.execution.layout`
`sections = request.execution.sections`
`animation = request.execution.animation`
`output = request.execution.output`.
No additional projection field or hidden default is
introduced.
### 635. Projection execution settings are passed unchanged
The four embedded projection settings:
`layout`
`sections`
`animation`
`output`
are passed to the frozen `OrthographicRequest` unchanged.
Application orchestration does not clone them into new
policy DTOs, reorder sections or alter output selection.
### 636. Original CadInput identity is preserved
The exact `cad_input` object supplied to the final
application facade is passed to:
`generate_orthographic_projection`.
Application orchestration does not decode, re-encode,
re-import, transform or replace that CAD carrier.
### 637. Exact result type
Successful final application generation returns the exact
frozen:
`OrthoLearnResult`
returned by:
`generate_orthographic_projection`.
Application v1 introduces no result wrapper around the
projection result.
### 638. Application to_wire
Application v1 exposes:
`to_wire(value)`
for its own supported public DTOs, enums and errors.
The result consists only of JSON-compatible primitive
values, objects and arrays.
Embedded frozen DTOs delegate to their authoritative frozen
wire semantics rather than receiving a second application
wire definition.
### 639. ProjectionExecutionSpec wire schema
The exact wire object for `ProjectionExecutionSpec` has
exactly these keys in this canonical order:
`layout`
`sections`
`animation`
`output`
`sections` is represented as a JSON array preserving tuple
order.
### 640. PlanarProjectionRequest wire schema
The exact wire object for `PlanarProjectionRequest` has
exactly these keys in this canonical order:
`api_version`
`orientation`
`execution`
The embedded orientation object uses the authoritative
Public Orientation v1 wire representation.
### 641. AxialProjectionRequest wire schema
The exact wire object for `AxialProjectionRequest` has
exactly these keys in this canonical order:
`api_version`
`orientation`
`execution`
The embedded orientation object uses the authoritative
Public Orientation v1 wire representation.
### 642. Frozen serializers remain authoritative
Application serialization delegates embedded projection
DTO serialization to frozen:
`ortholearn.api.v1._serialization.to_wire`
and embedded orientation DTO serialization to frozen:
`ortholearn.orientation.v1.to_wire`.
Application v1 must not duplicate the wire implementation
of an embedded frozen DTO.
### 643. Exact ApplicationErrorCode
The exact Public Application v1 error-code enum is:
`ApplicationErrorCode`
with exactly these values:
`INVALID_API_VERSION`
`INVALID_PLANAR_REQUEST`
`INVALID_AXIAL_REQUEST`
`INVALID_CAD_INPUT`
`UNSUPPORTED_CAD_FORMAT`
`CAD_IMPORT_FAILED`
`ORIENTATION_FAILED`
`PROJECTION_FAILED`
No generic confidence, candidate-selection or workflow-mode
error code exists in Application v1.
### 644. ApplicationError exact schema
The exact public application error payload is:
`ApplicationError`
with exactly:
`api_version: str`
`code: ApplicationErrorCode`
`message: str`
`field_path: str | None`
`api_version` is exactly `"v1"`.
`message` is non-empty.
### 645. ApplicationApiError
The only public application facade exception is:
`ApplicationApiError`.
It exposes exactly one public payload attribute:
`.error`
whose value is an `ApplicationError`.
No `OrientationApiError`, `OrthoLearnApiError`, OCP or
orthocore exception escapes a final application facade.
### 646. Application field-path grammar
Application error `field_path` uses the same structural
grammar frozen by the lower public APIs:
`segment ("." segment | "[" index "]")*`
The only public application roots are:
`cad_input`
or:
`request`.
Canonical application request paths include:
`request.api_version`
`request.orientation`
`request.execution`
`request.execution.layout`
`request.execution.sections`
`request.execution.animation`
`request.execution.output`.
### 647. Root validation error mapping
If `cad_input` is not a frozen `CadInput`, a final
application facade raises:
`INVALID_CAD_INPUT`
with:
`field_path = "cad_input"`.
If the planar request root is not
`PlanarProjectionRequest`, the planar facade raises:
`INVALID_PLANAR_REQUEST`
with:
`field_path = "request"`.
If the axial request root is not
`AxialProjectionRequest`, the axial facade raises:
`INVALID_AXIAL_REQUEST`
with:
`field_path = "request"`.
A facade-visible unsupported application API version maps
to:
`INVALID_API_VERSION`
with:
`field_path = "request.api_version"`.
### 648. Orientation failure mapping
Any `OrientationApiError` raised while resolving the
explicit orientation commitment is converted to:
`ApplicationApiError`
with:
`code = ORIENTATION_FAILED`.
An orientation error path rooted at:
`request`
is translated under the application request as:
`request.orientation`.
For example:
`request.approximate_up_reference`
becomes:
`request.orientation.approximate_up_reference`.
A null orientation error path remains null.
Unexpected exceptions during orientation resolution are
also closed as:
`ORIENTATION_FAILED`
with a null field path.
### 649. Frozen projection failure mapping
Any `OrthoLearnApiError` from the frozen projection facade
is converted to `ApplicationApiError`.
Frozen projection codes:
`UNSUPPORTED_CAD_FORMAT`
and:
`CAD_IMPORT_FAILED`
retain those same corresponding Application v1 codes.
A frozen projection failure whose path is rooted at
`cad_input` retains that public CAD path.
All other frozen projection failures map to:
`PROJECTION_FAILED`.
Frozen projection request paths are translated into the
Application v1 schema:
`request.layout`
→ `request.execution.layout`
`request.sections`
→ `request.execution.sections`
`request.animation`
→ `request.execution.animation`
`request.output`
→ `request.execution.output`
`request.orientation`
→ `request.orientation`.
Unexpected exceptions during frozen projection invocation
are closed as:
`PROJECTION_FAILED`
with a null field path.
### 650. Phase 24.2 freeze condition
Phase 24.2 is frozen only when:
1. rules 621-650 are present;
2. its architecture contract passes;
3. `src/orthocore` is unchanged from
   `ortholearn-v4.3-final`;
4. `src/ortholearn/api/v1` is unchanged from
   `ortholearn-v4.3-final`;
5. `src/ortholearn/orientation/v1` is unchanged from
   `ortholearn-v4.3-final`;
6. the complete repository regression passes;
7. `pip check` is clean;
8. `git diff --check` is clean.
No Application v1 runtime implementation is frozen by
Phase 24.2.

