# SolidCraft — acquisizione sorgenti

Commit fissato: `d28911c8bb97f4be8190043606174f5a87ee0f4b`

- ZIP completo: https://github.com/tangency-labs/solidcraft/archive/d28911c8bb97f4be8190043606174f5a87ee0f4b.zip
- Repository alla revisione: https://github.com/tangency-labs/solidcraft/tree/d28911c8bb97f4be8190043606174f5a87ee0f4b
- Kernel SolidCore incluso nel sottoalbero: https://github.com/tangency-labs/solidcraft/tree/d28911c8bb97f4be8190043606174f5a87ee0f4b/solidcore

**Stato:** il sorgente SolidCraft non è incluso nel pacchetto iniziale: il download del binario ZIP non è stato possibile dall'ambiente di preparazione. I collegamenti sono quelli della revisione usata nell'audit. Non sostituire automaticamente il commit con `main`.

## Completamento manuale
Scaricare lo ZIP dal link, inserirlo (senza modificarlo) in `03_SOLIDCRAFT/`, quindi aggiungere gli eventuali STEP mancanti in `06_MODELLI_STEP/` e ricomprimere l'intero pacchetto. Il README e l'inventario iniziali documentano lo stato originario; aggiornare l'inventario se si aggiungono file.

## Completamento automatico (facoltativo)
Estrarre soltanto `completa_pacchetto.py` accanto allo ZIP iniziale, installare/avere Python 3 e lanciare dal terminale:

```
python completa_pacchetto.py Pacchetto_Google_AI_Studio_CAD_Rev3.zip
```

Lo script scarica il sorgente dal link fissato, controlla il contenuto dell'archivio e genera una copia separata con suffisso `_con_SolidCraft.zip`; non modifica lo ZIP iniziale e non esegue il codice scaricato. Richiede connessione a GitHub e spazio su disco. La rete e la validazione del download non sono state collaudate in questo ambiente; la sintassi dello script è stata verificata. Non recupera gli STEP mancanti. La verifica del contenuto e l'hash non costituiscono una firma di autenticità indipendente.

## Licenze
Conservare integralmente licenze, NOTICE, copyright, attribuzioni e manifest delle dipendenze. Il capitolato distingue le licenze del progetto, del kernel e degli asset. Verificare i termini effettivi prima di riutilizzare i sorgenti.
