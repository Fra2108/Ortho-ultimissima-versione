# Pacchetto di revisione del motore CAD — Rev. 3.0

## Inizia da qui
1. Leggere `00_MESSAGGIO_GOOGLE_AI_STUDIO.txt`.
2. Leggere integralmente `01_CAPITOLATO/Capitolato_implementazione_motore_CAD_Rev3.md`, unica specifica vincolante. La Parte IX prevale in caso di conflitto.
3. Estrarre lo ZIP originale in `02_APP_ORIGINALE/` in una cartella di lavoro separata e preservare la baseline. Non eseguire indiscriminatamente script o dipendenze contenuti nei sorgenti: esaminarli prima, in un ambiente isolato.
4. Acquisire SolidCraft come indicato in `03_SOLIDCRAFT/ACQUISIZIONE.md` se l'archivio sorgente non è già presente.
5. Consultare le tavole ideali, le schermate e i modelli STEP. Verificare che gli STEP corrispondano alle tavole prima del collaudo.

## Stato della consegna
- Incluso: capitolato Rev. 3.0, ZIP originale completo e non modificato della app, report PDF delle 46 regole, specifiche precedenti, Rev. 2.0 (storica), 3 PDF ideali, 2 immagini ideali, 14 schermate della app e 9 STEP estratti dal dataset della app.
- NON incluso fisicamente: archivio sorgente SolidCraft. Il tentativo di download nell'ambiente di preparazione non è riuscito. Il commit di riferimento è `d28911c8bb97f4be8190043606174f5a87ee0f4b`. Link e script di completamento sono inclusi; non sono un sostituto del codice sorgente.
- NON reperiti con identificazione certa: gli STEP originali dei tre componenti 01 (forcella), 02 (flangia trilobata), 03 (disco Ø65). I nove STEP presenti nella app includono due valvole e sette modelli di prova; non attribuire arbitrariamente uno di questi ai tre componenti. Richiedere i tre STEP originali prima del collaudo specifico.
- Le immagini sono i file originali ricevuti nella conversazione, raggruppati per fase. Il report PDF contiene schemi illustrativi e tavole; gli schemi non sono risultati di una nuova esecuzione.
- Non sono stati aggiunti sorgenti di altri progetti. Nessuna modifica all'app originale. L'archivio è una consegna di materiali di sviluppo, non l'app aggiornata.

## Struttura
| Cartella | Contenuto |
|---|---|
| `01_CAPITOLATO` | Rev. 3.0 vincolante |
| `02_APP_ORIGINALE` | ZIP originale |
| `03_SOLIDCRAFT` | Revisione, URL, mappa sorgenti, script opzionale per completare il pacchetto |
| `04_TAVOLE_IDEALI` | Tre PDF e due immagini di riferimento |
| `05_PROIEZIONI_GENERATE` | Immagini originali, prima e dopo l'integrazione delle regole |
| `06_MODELLI_STEP` | Nove STEP del dataset originale |
| `07_DOCUMENTAZIONE_STORICA` | Report illustrato, specifiche 46 regole e Rev. 2.0, non vincolanti se in conflitto con Rev. 3.0 |
| `00_INVENTARIO.csv` | Dimensioni e SHA-256 dei file presenti all'origine (escluso l'inventario stesso) |

## Prima di inviare a un servizio esterno
Controllare autorizzazioni, proprietà intellettuale, eventuali credenziali, segreti e dati riservati nel sorgente originale e nei modelli. Il pacchetto conserva integralmente lo ZIP della app, senza redazione o audit di sicurezza completo. Se Google AI Studio non accetta archivi annidati o non può estrarli, estrarre in locale i file e allegare quelli necessari; non presumere che abbia accesso ai link o a un compilatore nativo.
