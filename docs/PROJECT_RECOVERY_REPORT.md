# Plains — Project Recovery Report

Data: 21 dicembre 2026. Baseline: `matteo/development`, commit
`4a6d753ee945b483eb006cdb595e4df80efdf08f` del 10 dicembre 2026.

## 1. PROJECT RECAP

**Plains ha già un insieme sostanziale di funzionalità scientifiche implementate.
Non emerge una necessità di ricostruire l'applicazione o rieseguire la vecchia
roadmap. Il punto di ripresa è la validazione della baseline e la gestione di pochi
problemi circoscritti, distinguendo accettazione del prodotto e verifica tecnica.**

Plains è un quaderno di laboratorio per celle solari a perovskite: progetta chimica
e fabbricazione, genera esperimenti con substrati, conserva misure e originali,
permette revisione e analisi e prepara il deposito in NOMAD. Organization,
Planes, Collections e canvas fanno parte del prodotto originario. Materials e
Solutions rimangono concetti scientifici e tabelle di inventario; non sono più
pagine CRUD obbligatorie del percorso GUI.

La storia distingue tre livelli:

- **Decisioni registrate come approvate:** conservare Plains e le sue correzioni;
  usare LabFlow come riferimento funzionale; mantenere canvas, stack, chimica,
  fabbricazione, PDF, permessi e NOMAD; consentire import senza Process;
  evitare un secondo modello scientifico, Workspace obbligatori e AI/LLM.
- **Implementazioni presenti:** import esplorativo, provenienza durevole,
  correzioni tracciate, curve reali, analisi JV, export locale, preparazione NOMAD,
  wizard di import e interventi di chimica/UI. La loro presenza è verificabile
  nel codice e nei commit, anche quando il registro dei lavori non è aggiornato.
- **Accettazione non ricostruibile integralmente:** i messaggi originali di
  approvazione dei singoli interventi successivi non sono tutti disponibili.
  Un commit o uno screenshot non sostituisce l'approvazione umana.

Fonti versionate: [README](../README.md), [architettura](ARCHITECTURE.md),
[flusso scientifico](SCIENTIFIC.md). Le decisioni storiche sono sintetizzate in
questo report. Le ulteriori fonti locali `workbench/REGOLE.md` e
`workbench/LAVORI.md` non sono versionate e non sono necessarie per comprendere
la baseline; non saranno presenti in un clone pulito.

### Metodo e limiti

Sono stati confrontati documentazione, Git, sorgenti, test, inventario degli
archivi e contenuto dello snapshot. I controlli operativi hanno usato copie in
`/tmp`, credenziali sintetiche e un PostgreSQL 17 temporaneo con dati in RAM,
senza montare volumi del progetto. Il riavvio richiesto dall'utente ha eliminato
il primo ambiente temporaneo; la verifica browser è stata ripresa ricreandolo.

Nessuna modifica a codice, configurazioni esistenti, documenti storici o dati
reali. Nessun checkout, reset, merge, stash, commit, migrazione di un deployment
o upload scientifico esterno. Questo report è il solo nuovo documento prodotto.
Le conclusioni distinguono esecuzione diretta, riscontro statico e testimonianza
storica. Non si certificano produzione, corpus reali o compatibilità live NOMAD.

## 2. WORKBENCH INVENTORY

`workbench/` contiene **49 file** ed è esclusa localmente da Git tramite
`.git/info/exclude`, regola `/workbench/`. Non è una dipendenza del runtime.

| Materiale | Classificazione e rilevanza attuale |
|---|---|
| `REGOLE.md` | Direzione conservativa registrata come approvata il 26 novembre. Riferimento progettuale vigente, subordinato alle istruzioni esplicite attuali. |
| `LAVORI.md` | Registro consolidato, utile per decisioni e rinvii ai vecchi audit. L'intestazione dice 26 novembre, ma include anche la successiva soluzione del tema. Non è un elenco affidabile di tutto ciò che manca oggi. |
| `ROADMAP.md` | Sequenza provvisoria WO-00–09. Supera esplicitamente la precedente roadmap Product Model / Scientific Core. Molti obiettivi sono già implementati; non autorizza nuovi interventi. |
| `WO-00.md` | Incarico storico di inventario, ancora marcato «ready», mentre `LAVORI.md` ne registra la decisione di baseline. Stato del documento superato; non va rieseguito come prerequisito automatico. |
| `README.md` | Indice e istruzioni di interpretazione della workbench. Il divieto di report aggiuntivi non impedisce questo report, esplicitamente richiesto dall'utente. |
| `AVVIO.md` | Guida dichiaratamente storica. Utile per il deployment `/plains/` via porta 81; porte e modalità dipendono dagli override Compose e non vanno generalizzate. |
| `zip-it.sh` | Utility di preparazione review; non eseguita in questa attività. Lo ZIP prodotto non equivale a backup di database e volumi. |
| `plains-review-20261130-163548.zip` e `.sha256` | Snapshot di confronto, integro rispetto al checksum allegato. Manifest: commit `22bed2b415b67ed471f005d59ded3ddfb21c0c2f`, 512 file più `_manifest.json`. Contenuto letto senza estrarlo sopra il repository. |
| `zip-explorer-fixtures/` | Quattro fixture sintetiche: `valid_perovskite.zip`, `unsafe_traversal.zip`, `ambiguous_metadata.zip`, `invalid_not_zip.txt`. Materiale utile per regressioni; non sono dataset sperimentali reali. |
| `screenshots/` | 36 immagini di import, risultati, analisi, NOMAD, chimica, responsive e temi. Evidenza visiva storica, non prova dell'esito operativo attuale o dell'accettazione. |

Checksum verificato dello snapshot:

```text
2360a52b4cba62b88dd4d96621c41bf54466c27abc49ef564692ea8e4b72c28f
```

Tutti i file dello snapshot sono ancora presenti. Dieci hanno contenuto diverso:
`AGENTS.md`, `docs/UI_GUIDELINES.md`, sette file frontend relativi a tema/layout
(`AppLayout`, `ColorSchemeToggle`, `theme-provider`, tema Mantine, CSS, `main`,
layout `_gui`) e `workbench/LAVORI.md`. Le differenze applicative corrispondono
ai successivi fix UI; lo snapshot precede anche i due test di tema/consistenza
aggiunti nel commit del 10 dicembre. È uno snapshot selettivo: non comprende
Git, database, volumi, tutti gli artefatti/configurazioni o tutte le fixture.
Non è una copia completa per disaster recovery.

Duplicazioni verificate: sei dei sette file della workbench inclusi nello ZIP
sono copie identiche di quelli esterni; differisce `LAVORI.md`. Inoltre
`screenshots/WO-08/02-group-comparison.png` e `03-hysteresis-analysis.png` sono
identici byte per byte: non documentano due verifiche visive indipendenti.

**Materiale citato ma assente:** `workbench(4).zip`, la precedente directory
`reports/`, i vecchi `STATUS.md`/`TODO.md`, i report FOUNDATION/PERSISTENCE/
SECURITY/DEPLOY/UI originali e un repository o archivio sorgente LabFlow.
Gli esiti riportati in `LAVORI.md` restano testimonianze secondarie quando non
riconfermabili dal codice/test attuale. I benchmark storici «Saif» e «Gennaio»
non sono stati rieseguiti né trattati come verità sull'identità fisica dei campioni.

Fuori dalla workbench:

- `docs/ARCHITECTURE.md`, `SCIENTIFIC.md`, `NOMAD.md`, `OPERATIONS.md`,
  `USER_GUIDE.md`, `UI_GUIDELINES.md`: documentazione corrente, da confrontare
  comunque con il codice.
- `docs/plans/`: dieci piani storici, alcuni con intestazioni «Proposed» o
  «TODO» ormai superate dall'implementazione. Non sono un backlog automaticamente
  valido. In particolare il piano di restore supersede parte del piano trash.
- `tasks/task1_…`–`task5_…` e `tasks/status.md`: piano e audit di giugno/luglio,
  con aggiornamenti sovrapposti e conclusioni storiche già corrette in seguito.
- `specs/README.md`: solo un indice generico, senza ulteriori specifiche operative.

## 3. DEVELOPMENT TIMELINE

| Periodo / commit | Evoluzione significativa e interpretazione |
|---|---|
| Giugno 2026 | Sviluppo della GUI scientifica, Organization e flusso Process → Experiment. `ddc03d7`/`8fbed7e`: rimozione delle pagine Materials/Solutions dal flusso GUI; non scomparsa della chimica. |
| 22–24 giugno | Task 1–5: refactor, sicurezza, suite backend/frontend, normalizzazione dati (`5f1b599`, `a1d587d`) e integrazione (`c8f02c0`). I report storici descrivono anche gate inizialmente incompleti o test vacui. |
| 2–3 luglio | Persistenza normalizzata e letture bulk; `719429e` corregge test GUI e scrittura NOMAD. `a051671` corregge loop di selezione, salvataggio substrati e 500 mascherati come CORS. Non riproporre come aperta la precedente incapacità di riprodurre il loop. |
| 6–10 luglio | Ciclo NOMAD simulato (`84867e2`), PDF editabili e import, trash/restore (`422deef`, `79f07d5`), temi e miglioramenti degli esperimenti. |
| 13–22 luglio | Allineamento NOMAD, UV-Vis (`9bbf264`), backup/restore (`6c7ed19`), chimica/materializzazione e fedeltà della composizione (`20b1068`), hardening. Baseline originaria conservata: `5e31286` del 22 luglio. |
| 17–20 novembre | Istruzioni consolidate (`1ac026f`), test di persistenza (`41b8293`, `b81b850`), Python 3.12 (`f0922ce`), componenti UI e ZIP explorer (`dd8711d`). |
| 21–25 novembre | Iterazioni ZIP/import, selezione batch e grouping; `15c1e39` aggiunge membership persistente. `5d58651` rimuove il precedente percorso di import. Non conclude la storia dell'import. |
| 26 novembre | Decisione conservativa registrata in `REGOLE`/`LAVORI`: continuare il ramo locale senza rollback al remoto storico. Checkpoint `1c666f1`; nuovo import e provenienza (`8e0ef5b`), correzioni (`c42bf4c`), metriche/metadati (`d08541a`), consolidamento (`0eb5080`). |
| 27–28 novembre | Analisi e risultati durevoli (`053ef5a`), filtri NOMAD (`07b0b82`), integrità (`885204c`, `d34c540`), export locale (`959e1f6`), documentazione (`1269863`). Wizard e review import (`5a4309c`, `6d10ab9`, `eca4437`). |
| 29–30 novembre | Aiuti deterministici di preparazione chimica e responsive (`21dae78`, `22bed2b`); snapshot di review del 30 novembre basato su `22bed2b`. |
| 10 dicembre | `4a6d753`: tema unico, light/dark/system coerenti tra Mantine e shadcn, layout e nuovi test visivi. È la baseline corrente. |

Stato Git osservato: working tree inizialmente pulito; ramo locale e ref di
tracking `origin/matteo/development` entrambi a `4a6d753`, divergenza locale 0/0.
`master` e `origin/master` sono a `5e31286`. Nessun tag locale. Esistono numerosi
ref remoti storici; non dimostrano che lavori incompleti su quei rami debbano
essere portati sul ramo attuale. Non è stato eseguito fetch o controllo live del
server Git: il tracking locale non certifica il tip remoto odierno.

Le verifiche precedenti sono ricostruibili soprattutto attraverso `LAVORI.md`,
non attraverso i log originali:

| Fonte storica | Esito dichiarato e limite |
|---|---|
| PERSISTENCE-FIX-01 | Cinque regressioni mirate, 16 test di persistenza e 114 frontend verdi; resta last-writer-wins tra sessioni. |
| REGRESSION-01 | 109 frontend e 549 backend verdi in isolamento; integrazione/E2E completa non eseguita. |
| SECURITY final gate / DEPLOY-02C | 57 test NOMAD e, nel successivo ambiente Python 3.12, 565 backend dichiarati verdi. Non sono conteggi rieseguiti da questa recovery. |
| UI foundation/componenti | 114 frontend e build verdi dichiarati, inizialmente senza browser. Il registro successivo riferisce verifiche Playwright di tema e consistenza a 1440/960 px. |
| `tasks/status.md` di giugno/luglio | Riferisce CI verde, ma descrive anche mock e fuzz inizialmente vacui e correzioni successive. Non prova lo stato della CI odierna. |

Queste testimonianze spiegano i fix da preservare; le verifiche di questa recovery
sono riportate separatamente in §5 e nell'addendum finale.

## 4. WORK RECONCILIATION

`COMPLETED` indica implementazione riscontrata nello scope descritto, non
certificazione universale o approvazione retroattiva. `PARTIALLY COMPLETED`
segnala un limite specifico; `UNKNOWN` l'assenza di prove sufficienti.
`SUPERSEDED` identifica un obiettivo o una diagnosi sostituiti. Non è stata
dimostrata una regressione rispetto a una baseline prima verificata corretta:
nessuna voce viene etichettata `REGRESSED` solo perché oggi esiste un problema.

| Attività storica | Stato attuale | Evidenza e limite |
|---|---|---|
| FOUNDATION / inventario iniziale | UNKNOWN per l'audit completo originale | È riassunto in `LAVORI`; manca la matrice originale dei 18 workflow. Questa recovery verifica autonomamente la baseline corrente. |
| AGENT-DOC-003 | COMPLETED | `AGENTS.md` canonico; `CLAUDE.md` importa `@AGENTS.md`. Caricamento da Pi non rieseguito. |
| PERSISTENCE-01–03C / FIX-01 | COMPLETED per i fix descritti | `store/backend.ts`: salvataggi serializzati, errore senza token, backup per utente, cancellazione solo dopo uguaglianza di contenuto, replay dello stato corrente. `backend.test.ts` e `backendMapping.test.ts` passano. Concorrenza tra sessioni resta un limite. |
| MAINTENANCE / dipendenze | COMPLETED per configurazione presente | Workspace Bun, `bun.lock`, patch Mantine dichiarata nel `package.json` root; runtime/CI Python 3.12. Nessuna reinstallazione frozen o nuova analisi delle vulnerabilità. |
| SECURITY-01/02 | COMPLETED per le protezioni riscontrate | Ownership esperimenti, confinamento archivi per utente, whitelist e test IDOR/ownership nella suite backend. Non equivale a un nuovo audit completo di sicurezza. |
| DEPLOY non-root | COMPLETED per l'override prod | `compose.prod.yml`, Dockerfile backend con `RUN_AS_USER`, stage nginx non-root su 8080. Il default dev rimane distinto; topologia effettiva di produzione UNKNOWN. |
| UI foundation / componenti | COMPLETED | `PageHeader`, `SectionLabel`, separazione Mantine/shadcn e tema unico presenti. Ultimo intervento `4a6d753`; non occorre una migrazione di UI library. |
| WO-00 baseline | COMPLETED come decisione storica registrata | `LAVORI` registra continuazione sul ramo locale; il file WO non aggiornato non implica che la scelta sia ancora da fare. |
| WO-01 navigazione | COMPLETED | `AppLayout.tsx`: Research e Data & Analysis, Experiments come prima voce; landing Organization conservata. Accettazione esplicita registrata in `LAVORI`. |
| WO-02 design | PARTIALLY COMPLETED come obiettivo aperto | Design, preparazione, varianti e aiuti di chimica presenti, con ulteriori miglioramenti il 29 novembre. Non esiste una specifica finale del WO che consenta di certificare ogni requisito UX; non è dimostrata una necessità di riscriverlo. |
| Vecchio ZIP import / IMPORT-01–FINAL | SUPERSEDED come soluzione | Il percorso rimosso in `5d58651` è seguito dal nuovo import. Invarianti recuperate in parser, provenance, gruppi e test; non ripristinare il vecchio wizard dallo snapshot storico. |
| WO-03 import esplorativo | COMPLETED per il flusso corrente | `ImportDataModal.tsx`, `components/import/Step*`, `zip_explorer.py`, `zip_import.py`: preview, selezione, nuovo/esistente, gruppi e conferma; append con avviso di possibili duplicati. |
| WO-04 integrità/provenienza | COMPLETED per il percorso corrente | `ImportedSourceFile`, `source_store.py`, membership UUID, source locator, originali verificabili; test `test_source_integrity`, `test_snapshot_integrity`, `test_results_integrity` passano. Non prova compatibilità di ogni vecchio schema. |
| WO-05 correzioni | COMPLETED per le operazioni implementate | `ScientificReviewPanel`, API `/results/{id}/corrections`, cronologia, motivo, autore, idempotenza e protezione dai salvataggi obsoleti; test dedicati passano. |
| WO-06 Results | COMPLETED per JV e originali | `Results.page.tsx`, curve instrumentali, direzioni, file originali e preparazione NOMAD. Riconoscimento di altri formati non implica analisi numerica completa di ciascuno. |
| WO-07 Analysis | COMPLETED per analisi JV dichiarate | `analysis.ts`, `ScientificOverview`, `AnalysisCharts`, 24 test di analisi nella suite frontend: statistiche, gruppi, istogrammi, curve, correlazione e isteresi. Nessun motore analitico generico richiesto. |
| WO-08 NOMAD/export | PARTIALLY COMPLETED rispetto al deposito reale | Export locale e preparazione autorevole da DB implementati e testati; mapping e mock presenti. Validazione dei plugin nel vero Oasis e deposito reale UNKNOWN. |
| WO-09 consolidamento | PARTIALLY COMPLETED | Documentazione e regressioni esistono; rimangono lint backend, percorso di aggiornamento schema e verifiche esterne. Non è giustificata una pulizia indiscriminata. |
| Trash e restore | COMPLETED per i flussi implementati | `services/trash.py`, API/UI Trash, diff delle collections e test backend; `trash-restore-roundtrip.spec.ts` esercita i round-trip nel browser. Il vecchio «restore non funziona» non è una diagnosi attuale dimostrata. |
| Piano export PDF «Proposed» | SUPERSEDED come stato documentale | `processExport.ts` usa `pdf-lib`; versione schema 5 e ladder in `pdfSchema.ts`. La capacità è implementata. |
| Piano import PDF, core e scelta modifica/copia | COMPLETED per il codice presente | `pdfImport.ts`, `pdfDigest.ts`, `PdfDigestView.tsx`, `useStartOrAddUpload.tsx`: il piano che segnala ancora la UI come da fare è parzialmente obsoleto. Copertura browser del core distinta dal percorso completo di copia, permessi e allegati. |
| PDF: intero percorso UI, sharing e auto-attach | UNKNOWN come accettazione end-to-end | Il percorso d'ingresso e la selezione esistono; non è dimostrata in questa recovery ogni combinazione prevista dal piano. Non classificare automaticamente «NOT STARTED». |
| Piani PubChem / ELN / composition fidelity | PARTIALLY COMPLETED sull'intero sistema | Materializzazione, enrichment, ruoli e quantità relative sono nel codice e nei test. Componenti dei plugin e prova live fuori dal repository non verificati; manca anche DDL di startup per due colonne (§7). |
| Piano batch2 / UV-Vis | PARTIALLY COMPLETED sull'intero sistema | Riconoscimento UV-Vis e mapping `LabUVvisMeasurement` presenti; benchmark sui vecchi dataset e parser plugin esterno non rieseguiti. |
| Piano File Upload status | COMPLETED per tracker esistente | `UploadFlowStatus.tsx`, target picker e stato condiviso presenti. La successiva importazione durevole ha modificato la semantica dei risultati da conservare. |
| Workspace obbligatorio / Product Model / Scientific Core sostitutivo | SUPERSEDED | Direzione esplicitamente sostituita da `ROADMAP` e `REGOLE`. Nessuna ragione per implementarla oggi. |
| Port integrale LabFlow, AI/LLM, engine generico | NOT STARTED e deliberatamente esclusi | Fuori dalla direzione approvata; non sono funzionalità mancanti da recuperare. |

I numeri dei WO nelle cartelle screenshot non coincidono sempre con quelli della
roadmap: per esempio WO-08 contiene analisi e WO-09 immagini NOMAD. La
riconciliazione usa funzionalità, sorgenti e commit, non la sola etichetta.

## 5. CURRENT STATE

### Architettura e stack

La struttura resta quella di Plains: React/TypeScript/Vite, TanStack Router e
Query, AppContext e BackendAdapter; FastAPI/SQLModel/SQLAlchemy; PostgreSQL;
filesystem per originali e stash NOMAD; Docker Compose. Versioni installate
osservate: React 19.2.7, Vite 7.3.8, TypeScript 5.9.3, Mantine 7.17.8,
Playwright 1.65.1, Bun 1.4.5, Python 3.12.16. Non è stata verificata una
reinstallazione completa da lockfile su macchina pulita.

```mermaid
flowchart LR
  GUI[React / AppContext] --> API[FastAPI]
  API --> DB[(PostgreSQL)]
  API --> SRC[(Originali importati)]
  API --> STASH[(Archivi NOMAD)]
  API --> NOMAD[NOMAD opzionale]
```

| Area | Disponibile e livello di completezza | Limiti e cosa preservare |
|---|---|---|
| Frontend | GUI scientifica Mantine, auth/admin shadcn, routing lazy, sidebar e stato centrale. Type-check e build passano. | Preservare tema unico, patch Mantine e guard stale-chunk; build locale non certifica deployment nginx. |
| Backend/API | Router per utenti/login, processi, esperimenti, risultati, inventory, analisi, planes/folders, state, trash, NOMAD, ZIP ed export. Client OpenAPI generato. | 644 test backend passano; lint completo non passa. Preservare contratti e filtri ownership/sharing. |
| Database | Modello normalizzato con UUID, JSONB per strutture flessibili, membership dei gruppi e cronologia correzioni. | `create_all` + DDL ad hoc; Alembic divergente e non eseguito allo startup. Non lanciare migrazioni storiche sul deployment. |
| Organization/canvas | Planes, Collections, note, testo, folders, placement e condivisione. Trash/restore dedicati. | Sono capacità esistenti da conservare; non imporre il canvas come prerequisito all'import. |
| Esperimenti | Generazione da Process e creazione senza Process per dati pregressi; substrati e collegamento ai risultati. | Un unico modello comune ai due percorsi. Conservare semantica delle selezioni e sincronizzazione unidirezionale. |
| Materiali/chimica/fabbricazione | Ricette inline, solventi/soluti, stock, commerciali, varianti e stack; preparazione sperimentale; materializzazione inventario per NOMAD. | Errore specifico nella conversione mol → volume (§7). Non reintrodurre GUI CRUD inventory come requisito senza decisione. |
| Import/esplorazione | File, cartelle, ZIP; inventario/preview e selezione; wizard Load–Explore–Organize–Review; nuovo esperimento o append. | Parsing JV strutturato, altri formati riconosciuti. Non generalizzare il supporto a ogni strumento o formato. |
| Processing | Registro dei tempi delle fasi; date esperimento derivate da inizio prima fase/fine esperimento; varianti dei parametri. | È la fabbricazione esistente, non un engine universale di elaborazione dati. Preservare date e unità. |
| Tools | Aiuti nel contesto della ricetta: volumi solventi, concentrazioni, calcolo inverso massa, riscalatura proporzionale; enrichment PubChem implementato. | Non esiste una pagina Tools autonoma. Non è una lacuna rispetto a requisiti approvati; nessuna chiamata PubChem reale in questa recovery. |
| Results/review | Metriche JV, direzioni, curve raw, device groups, originali scaricabili, findings, scaling/edit, esclusione/ripristino e cronologia. | Non sostituire originali con valori corretti. Preservare risultati durevoli anche senza upload NOMAD. |
| Analysis | Statistiche descrittive, box plot/gruppi, istogrammi, curve sovrapposte, Pearson e isteresi; filtri di validità ed esclusione. | Scope principalmente JV, calcoli deterministici. Nessuna prova di un ambiente analitico generalista o di analisi completa UV-Vis/IPCE. |
| Export locale | ZIP esperimento con CSV misure/curve/correzioni, manifest e originali verificati; errore 409 se mancano o sono corrotti. | Test export/ownership/integrità passano. Preservare distinzione fra dato efficace e curve raw. |
| PDF | Export AcroForm con JSON canonico, versione 5, migrazioni e digest UI di modifica/copia/selezione. | Il core round-trip e il percorso UI completo richiedono evidenze distinte; non cambiare serializzazione senza versionamento. |
| NOMAD | Preparazione locale, preview YAML, upload/polling/log, archivi falliti, mock e preparazione importati da DB. | Plugin richiesti nel target; nessun deposito reale verificato. Correzioni scalari incompatibili con raw e esclusioni parziali FW/RV sono bloccate intenzionalmente. |
| UI/UX | Miglioramenti progressivi, tema light/dark/system unico, componenti comuni e interventi responsive. | Nessun nuovo design system necessario. L'accettazione ergonomica con ricercatori e corpus reali resta distinta dai test sintetici. |
| Config/deployment | Override dev/test/prod, modalità Traefik o proxy esterno, prod non-root, backup di DB + originali + stash. | Deployment reale non ispezionato. Porte 5173/81/9000 dipendono dalla modalità; non modificare `.env` per forzare verifiche. |
| Test | Unitari frontend, backend, integrazione API, Playwright mock e real-backend, PDF, loop, persistence, trash, temi e responsive. | Esistenza non equivale a esecuzione. Alcuni test storici dipendono da fixture non versionate e alcuni mock sono troppo permissivi (§7). |

### Verifiche operative eseguite

Le prime verifiche sono state concluse prima del riavvio sullo stesso HEAD; i
risultati erano stati acquisiti nella conversazione. I log temporanei sono stati
persi con il riavvio. I controlli browser interrotti sono stati rilanciati.

| Controllo | Esito osservato / portata |
|---|---|
| Git e inventario | HEAD e tracking allineati localmente; tree inizialmente pulito; checksum ZIP corretto. |
| `bun test src/` | **228 pass, 0 fail**, 15 file, 416 assertion. Comprende parser, persistenza/mapping, lifecycle, analisi, chimica e strumenti ricetta. |
| `tsc --noEmit -p tsconfig.build.json` | **PASS**. |
| `bun run build` in copia temporanea | **PASS**; Vite segnala chunk oltre 500 kB. Warning di bundle, non errore funzionale dimostrato. |
| Backend `pytest tests/ --ignore=tests/integration -q --disable-warnings` in DB isolato | **644 pass**, 8 warning, 44,23 s. Config sintetica con superuser `admin@example.com`, URL NOMAD locale con `/api/v1`, credenziali reali assenti. HTTP NOMAD simulato nei test pertinenti. Nessuna misura di coverage raccolta. |
| Ruff check | **PASS**, versione 0.14.13. |
| Ruff format check | **FAIL**, 8 file da riformattare, 37 già formattati. Nessun autofix eseguito. |
| mypy | **FAIL**, 98 errori in 14 file su 45 controllati, versione 1.19.1. Include problemi di typing SQLModel/SQLAlchemy e stub PyYAML assenti. Non tutti equivalgono a bug runtime. |
| Conversione `soluteVolumeMl` | **Difetto riprodotto** con input sintetico; dettagli in §7. |
| Upgrade schema simulato | **Lacuna riprodotta**: `init_db` non ricrea `role`/`amount_relative` in una tabella preesistente priva dei campi. Solo DB temporaneo, non schema reale. |
| Avvio temporaneo | Backend Uvicorn e frontend Vite avviati con PostgreSQL isolato; login JWT sintetico e navigazione Processes osservati direttamente. |
| Browser integrazione | **18 scenari distinti passati in gruppi separati**: 9 flussi scientifici/persistenza/loop, 4 temi, 5 trash/restore. Esiti e limiti dei primi tentativi nell'addendum. Nessuna dichiarazione di suite intera verde in un singolo run. |
| PDF nel browser | **4 pass**: round-trip Process/Experiment; edit multipli; migrazione v2 → v5; rapporti solvente, quenching, nome substrato, scelta step e variazione. Core reale via Vite; non è il test dell'intero digest UI/permessi/copia. |

I primi tentativi backend con la configurazione sintetica iniziale avevano
fallimenti dovuti a superuser diverso da quello assunto da un test, URL NOMAD
senza `/api/v1` e mock globale incompatibile con il test «non configurato».
Il successivo run completo è quello sopra. Un primo tentativo browser era
bloccato dall'origine CORS temporanea non allineata: è stato corretto soltanto
l'ambiente di verifica, senza attribuire quei fallimenti all'applicazione.

Non eseguiti: avvio/rebuild dello stack dev o prod, teardown di suoi volumi,
restore di dati reali, suite API integration separata contro un deployment,
auth SSO reale, validazione live dei plugin NOMAD, deposito reale, benchmark
sui vecchi ZIP sperimentali, revisione completa di accessibilità o prestazioni.

## 6. LABFLOW INTEGRATION STATUS

L'integrazione voluta recupera usabilità ed elaborazioni deterministiche,
mantenendo chimica, fabbricazione, organizzazione e interoperabilità di Plains.
I sorgenti LabFlow originali non sono disponibili: non è possibile certificare
parità funzionale o fedeltà di un port integrale, che comunque non è l'obiettivo.

| Capacità selezionata | Stato ed evidenza |
|---|---|
| Import esplorativo | Integrata: preview, selezione e import su modello esistente, senza Process obbligatorio. |
| Conservazione evidenze/provenienza | Integrata: originali, percorso relativo, hash, locator, collegamento misura-sorgente, download ed export. |
| Regole e findings scientifici | Integrati selettivamente in `quality.ts`, `quality.py`, `importFindings.ts`; soglie contestuali distinte dai valori fisicamente invalidi. |
| Normalizzazione nomi / gerarchia / riferimento | Integrate come riconoscimento e proposte in `importFindings.ts` e `importGrouping.ts`, con etichette originali conservate. Le proposte non provano identità fisica. |
| Consolidamento gruppi | Integrato nel wizard con revisione/controllo utente; niente sostituzione del modello Plains con una gerarchia LabFlow. |
| Correzioni ed esclusioni | Integrate, con motivo, cronologia e stato efficace separato dagli originali. Scaling disponibile per metriche selezionate, non correzione universale di ogni tipo di dato. |
| Analisi e visualizzazione JV | Integrate: statistiche, confronto gruppi, correlazione, curve e isteresi. Test numerici presenti e passati. |
| Tools e processing generici | Port integrale non previsto. Plains dispone di strumenti specifici per ricette e fabbricazione; ulteriori funzioni LabFlow non documentate sono UNKNOWN, non backlog implicito. |
| Storage/state LabFlow, Workspace obbligatorio, pipeline generica, compatibilità AI | Deliberatamente esclusi dalle regole concordate. Nessun runtime AI/LLM individuato nelle dipendenze e nei percorsi applicativi esaminati. |

Evidenze dirette della selezione critica: `importFindings.ts` documenta la
conversione della soglia isteresi LabFlow da frazione 0,3 a 30 punti percentuali
nel modello Plains; `analysis.ts` documenta quartili interpolati; i test
`importFindings.test.ts` coprono normalizzazione, pair checks e gerarchia.

La direzione attuale è coerente con la conservazione di Plains. Il wizard a
quattro passi è un'evoluzione rispetto alla cautela iniziale verso wizard
sproporzionati: il solo numero dei passi non dimostra overengineering o una
deviazione approvativa. Per giudicarlo servono uso reale e revisione del
responsabile, non un rollback automatico.

## 7. VERIFIED ISSUES

### Problemi e limiti attuali

| ID | Evidenza | Implicazione e confine della conclusione |
|---|---|---|
| R-01 — volume del soluto in mol | `frontend/src/lib/solutionConcentration.ts`, funzione `soluteVolumeMl`: ramo `mol` divide anche per 1000, pur usando massa molare in g/mol e densità in g/mL. Prova eseguita: 1 mol × 100 g/mol, densità 1 g/mL → funzione 0,1 mL; massa/densità → 100 mL. | Errore di fattore 1000 riprodotto. Può influenzare volume totale stimato e concentrazioni su tale base quando il soluto è espresso in mol e ha massa molare/densità. Non dimostra che specifici dati reali siano errati. Nessuna correzione effettuata o ricalcolo autorizzato. |
| R-02 — aggiornamento schema incompleto | `SolutionComponent` contiene `role` e `amount_relative`; esiste migrazione Alembic `8598f5855f51`, ma `prestart.sh` esegue `init_db` e il suo DDL non aggiunge queste colonne. Simulazione su tabella esistente senza i campi: entrambi ancora assenti dopo `init_db`. | Un DB fresco funziona, come conferma la suite; un DB precedente senza quelle colonne non viene aggiornato da questo percorso. Prima di un futuro upgrade serve verificare in lettura lo schema reale e definire una modifica additiva autorizzata. Non è provato un guasto del deployment esistente. |
| R-03 — gate lint backend non verde | mypy: 98 errori/14 file; Ruff format: 8 file. Ruff check passa. | Debito di verifica confermato; non usare i conteggi del vecchio audit come stato corrente. Stub mancanti e typing statico vanno distinti dai difetti runtime. |
| R-04 — concorrenza tra sessioni | `HttpBackend.saveChain` serializza salvataggi della singola istanza; sincronizzazione con upsert e riconciliazione delle rimozioni, senza revisione ottimistica globale. Limite già registrato in `LAVORI` e nelle istruzioni dei test. | Protezioni su misure/correzioni non risolvono tutti i conflitti di edit su più tab/sessioni. Non è stata riprodotta una perdita di dati reali o condotto un test completo di concorrenza. È una limitazione strutturale da considerare nell'uso collaborativo. |
| R-05 — nome archivio NOMAD non univoco nel medesimo secondo | `api/routes/nomad.py` costruisce in più punti un nome da prefisso esperimento + timestamp al secondo; `create_secure_zip` scrive quel percorso in modalità `w`. La directory per utente evita collisioni tra utenti, non tra due richieste dello stesso utente/esperimento. | Collisione possibile per costruzione; non è stato riprodotto un incidente concorrente o un upload perso. Evitare di presentarla come perdita osservata. |
| R-06 — affidabilità di alcuni test storici | `plains-infinite-loops.spec.ts::mockApi` registra il catch-all `**/api/v1/**` dopo le route specifiche, che può oscurare; controlla pagine mock vuote. `integration/import-smoke.spec.ts` legge una fixture in `workbench/`, esclusa localmente da Git. Nella sequenza browser sono stati osservati anche 429 dopo il superamento del budget di login. | Quei test, da soli, non provano un flusso popolato né l'eseguibilità da clone pulito. La recovery usa anche test con backend reale, copia esplicita delle fixture sintetiche e gruppi di esecuzione separati. Non significa che l'intera suite sia vacua; il rate limit dell'app non è stato disabilitato. |

Le priorità non sono equivalenti: R-01 richiede una decisione scientifica
esplicita; R-02 è un gate per aggiornare deployment precedenti; R-03 riguarda
qualità/verificabilità; R-04 e R-05 vanno affrontati con scope mirato in funzione
dell'uso. Non è stata applicata alcuna correzione.

### Diagnosi storiche che non vanno riproposte automaticamente

- «NOMAD scrive solo JSONB»: superata. La route scrive anche i campi normalizzati
  `nomad_upload_id`, tempo/stato/entries; esiste il test dedicato.
- «I gruppi si ricostruiscono solo dal nome»: superata per il percorso attuale.
  Membership `device_group_id`, upsert dei gruppi e backfill conservativo presenti.
- «Import non disponibile» dopo `5d58651`: superata dai commit successivi.
- «Curve o analisi sono soltanto demo»: curve dal parser e analisi dei risultati
  effettivi presenti; nessuna necessità di reimplementarle da LabFlow.
- «Risultati non caricati su NOMAD vengono sempre eliminati»: lifecycle distingue
  staging temporaneo e import durevole; il backend non diff-elimina risultati
  o misure per la sola assenza in uno snapshot.
- «I container prod sono necessariamente root»: superata dagli override prod.
- «Tema Mantine separato da shadcn»: soluzione unica presente nel commit corrente.
- «I rapporti di stock non sono persistiti, quindi le quantità sono perse»:
  conclusione troppo ampia. Persistono i volumi assoluti e `reconstructStockModel`
  ricostruisce totale e rapporti equivalenti; i test stock passano.
- «FF NOMAD sicuramente errato»: il codice converte percentuale in frazione
  tramite `_fill_factor_fraction`. Resta distinta la verifica live dello schema
  installato, non svolta qui; non autorizza una diversa conversione arbitraria.

## 8. OPEN DECISIONS

1. **Accettazione della baseline corrente:** confermare come prodotto il flusso
   import/review/analysis presente, senza ripartire dai WO ormai coperti.
2. **Correzione R-01:** approvare o meno una modifica scientifica circoscritta,
   con casi equivalenti mg/mol, verifica delle concentrazioni e valutazione
   dell'eventuale impatto sui dati già utilizzati. Non ricalcolare dati storici
   automaticamente.
3. **Deployment:** identificare topologia reale e schema effettivo, versioni dei
   plugin NOMAD, strategia di upgrade e backup/restore dei tre storage. Le
   informazioni storiche non certificano la configurazione odierna.
4. **Gate di deposito reale:** scegliere ambiente/corpus di accettazione e
   autorizzazione separata prima di una prova sul vero NOMAD.
5. **Concorrenza:** chiarire necessità di edit simultaneo su più sessioni prima
   di introdurre meccanismi ulteriori di controllo versione.
6. **PDF e formati oltre JV:** decidere quali percorsi richiedono accettazione
   completa nel browser e quali capacità scientifiche aggiuntive sono davvero
   richieste. Non dedurle dal catalogo LabFlow assente.

Non sono decisioni aperte da riaprire senza nuove ragioni: sostituire Plains con
LabFlow, rendere Workspace obbligatori, migrare tutta la GUI verso una sola UI
library, aggiungere AI o introdurre un workflow engine generico.

## 9. MATURITY ASSESSMENT

**Applicazione scientifica funzionalmente avanzata, con consolidamento mirato
ancora necessario per alcune garanzie operative.** Non è un prototipo vuoto né
una roadmap ancora interamente da implementare.

La valutazione si fonda sul percorso comune design/import, persistenza degli
originali, correzioni autorevoli, analisi deterministiche, export locale, NOMAD,
PDF, canvas e suite eseguibili. Sono presenti correzioni di regressioni reali e
protezioni specifiche contro perdita di misure e history.

Non è però giustificata una certificazione di maturità produttiva generale:
restano un errore numerico circoscritto, una lacuna di upgrade, gate statici non
verdi e dipendenze esterne non verificate dal mock. Nessuna percentuale di
completamento è assegnata; non ci sono requisiti finali abbastanza chiusi da
renderla significativa.

## 10. RESUME POINT

Continuare da **`matteo/development@4a6d753`**, preservando l'implementazione
presente. Non ripristinare master di luglio o uno ZIP precedente: si perderebbero
capacità e fix successivi, oltre a creare rischi di compatibilità con dati più
recenti.

Il prossimo intervento sensato, dopo la revisione umana di questo report, è un
incarico piccolo su **R-01 e relativa verifica scientifica**, se approvato. In
parallelo organizzativo, prima di qualsiasi aggiornamento reale, occorre
accertare lo schema di produzione rispetto a R-02 con accesso in sola lettura.
Non serve un nuovo ciclo generale di audit o una nuova architettura.

Per tornare operativi bastano inizialmente questo report, `README`, la guida
utente e i documenti scientifico/NOMAD; aprire i piani storici solo quando una
decisione specifica li richiede.

## 11. NEXT STEPS

Queste sono proposte da revisionare, non work order già autorizzati.

| Priorità | Tipo | Attività e criterio di chiusura |
|---|---|---|
| 1 | Necessario prima di affidarsi al caso interessato | Decisione su R-01; eventuale fix scientifico minimo con verifica dimensionale, equivalenza mg/mol e non regressione sulle ricette/stock. Valutare esplicitamente l'impatto pregresso. |
| 2 | Necessario prima di aggiornare deployment precedenti | Verificare schema reale in lettura; risolvere R-02 con percorso additivo compatibile e test su DB fresco/precedente. Nessun `alembic upgrade head` alla cieca. |
| 3 | Necessario per un gate riproducibile | Ripristinare lint backend verde con scope separato da formule e persistenza; rendere disponibili le fixture necessarie da clone pulito e correggere i mock che possono rendere vacui i test. |
| 4 | Necessario per dichiarare interoperabilità reale | Accettazione su corpus concordato e, con autorizzazione separata, plugin/Oasis reale; documentare gli esiti senza equipararli al mock. |
| 5 | Miglioramento circoscritto | Eliminare collisioni R-05 preservando riferimenti archive/YAML; regressione concorrente sullo stesso utente/esperimento. |
| 6 | Condizionale all'uso collaborativo | Definire e verificare semantica multi-sessione R-04 prima di introdurre controllo versione. |
| 7 | Opzionale | Estendere accettazione PDF UI/permessi/copia/allegati e formati non-JV se utili al laboratorio; miglioramenti UX/accessibilità/performance basati su problemi osservati. |
| — | Non più giustificato come nuovo sviluppo | Reimplementare import, correzioni, Results, analisi JV, export locale, navigazione o tema già presenti; ripristinare pipeline import abbandonate; cancellare componenti o documenti solo perché vecchi. |
| — | Fuori direzione | Port integrale LabFlow, nuove gerarchie obbligatorie, AI/LLM, sostituzione dello stack e engine generici senza requisito approvato. |

### Addendum di verifica browser e chiusura

Le verifiche riprese dopo il riavvio hanno usato frontend Vite e backend Uvicorn
temporanei, database dedicato senza volumi persistenti, JWT reali per utenti
sintetici e NOMAD mock. Le impostazioni del repository non sono state modificate.
I test sono quelli esistenti, con una configurazione di esecuzione nella sola
copia temporanea per porte, serializzazione, output e selezione degli scenari.

| Scenari | Esito direttamente osservato |
|---|---|
| `create-objects-loops.spec.ts` | **2 pass**: generazione ripetuta di esperimenti da Processes e creazione dal picker; controllo degli oggetti persistiti oltre all'assenza di loop. |
| `import-smoke.spec.ts` | **1 pass**: ZIP → esperimento senza Process → Results → reload → download originale → append con conferma duplicati. |
| `jv-curve-inspection.spec.ts` | **1 pass**: import e ispezione curva reale. |
| `nomad-preparation.spec.ts` | **1 pass**: esclusione di misure escluse/local-only dalla preparazione. Nessun deposito reale. |
| `persistence.spec.ts` | **2 pass**: lettura dello stato persistito e modifica GUI scritta nel DB. |
| `scientific-analysis.spec.ts` | **1 pass**: import → analisi → grafici con dati. |
| `scientific-review-workflow.spec.ts` | **1 pass**: correzione conservata dopo reload. |
| `theme-consistency.spec.ts` | **4 pass** nel gruppo separato: default light, impostazioni condivise GUI/settings, aggiornamento system e migrazione della preferenza legacy. |
| `trash-restore-roundtrip.spec.ts` | **5 pass**, run finale 32,2 s: restore Process, Collection, Plane; eliminazione/ripristino Experiment con Results; restore orfano con scelta destinazione. Comprende verifiche dopo reload e confronto GUI/backend. |
| `pdf-roundtrip.spec.ts` | **4 pass**, 1,7 s: core round-trip e migrazioni descritti nella tabella di §5. |

**Limiti dei tentativi iniziali:** il primo gruppo di 18 test si è fermato con
11 pass, due fallimenti di login HTTP 429, un timeout nel test trash e quattro
scenari non eseguiti. Nel gruppo successivo tema/trash i quattro test tema e i
primi tre round-trip sono passati, ma un test ha atteso inutilmente il reload.
L'helper della skill `webapp-testing` avviava i server con stdout/stderr in pipe
senza consumarle. La trace mostrava richieste pendenti senza risposta HTTP di
errore. Dopo aver diretto i log dei server su file, i cinque test trash sono
passati insieme; il solo log backend ha prodotto circa 110 kB. Questi timeout
non sono stati riconfermati come difetti applicativi nel run corretto.

I 429 sono stati gestiti separando i gruppi, senza disabilitare il rate limit.
Il conteggio **18 + 4** riguarda scenari distinti con esito positivo osservato
almeno una volta, non un singolo comando totalmente verde, tutti i test
Playwright del repository o una verifica della build nginx di produzione.

Log della parte eseguita dopo il riavvio, temporaneamente disponibili in
`/tmp/plains-recovery-20261221/`: `browser.log`, `browser-isolated.log`,
`trash-final.log`, `pdf.log` e log runtime. Non sono un archivio permanente e
non contengono prove su dati reali. I risultati essenziali sono conservati qui.

I server temporanei sono stati arrestati; il container PostgreSQL di questa
recovery è stato fermato e rimosso tramite il suo `--rm`. Nessun volume dev è
stato montato o eliminato. Il solo nuovo file del repository è questo report;
nessun lavoro applicativo o work order successivo è stato avviato. La ripresa
dello sviluppo resta subordinata alla revisione umana richiesta dall'utente.
