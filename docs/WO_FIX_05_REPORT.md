# PLAINS — WO-FIX-05: analisi statica e debito tecnico

Data: 22 dicembre 2026. Branch: `matteo/development`; riferimento storico
`4a6d753`. Le modifiche locali dei WO-FIX-01–04 erano presenti all'avvio.

**Esito: PASS rispetto ai criteri di accettazione di WO-FIX-05**, con le
compatibilità locali SQLModel e il limite del controllo aggiuntivo `ty`
esplicitati sotto. Non viene dichiarato PASS lo script lint combinato che
comprende `ty`.

## 1. Baseline effettivamente eseguita

Prima delle modifiche al codice, usando le configurazioni del progetto:

| Controllo | Prima | Dopo |
| --- | --- | --- |
| `mypy app`, strict, 45 file | 98 errori in 14 file | **PASS**, 0 errori |
| `ruff check app` | PASS | **PASS** |
| `ruff format app --check` | 9 file non conformi | **PASS**, 45 file conformi |
| `tsc --noEmit -p tsconfig.build.json` | PASS | **PASS** |
| `tsc --noEmit -p tsconfig.json` | 5 TS2307 in `tests/pdf-roundtrip.spec.ts` | **PASS** |

Il numero di file non formattati è quindi **9**, rispetto agli 8 storici del
Recovery Report. I file inizialmente segnalati erano le route `export`, `nomad`,
`results`, `zip_explorer`, `core/db.py`, `models.py` e i servizi `nomad`,
`zip_explorer`, `zip_import`.

Strumenti rilevati: mypy 1.19.1, Ruff 0.14.13, SQLModel 0.0.31, PyYAML 6.0.3;
TypeScript e browser usano le dipendenze frontend già bloccate e disponibili.

## 2. Classificazione degli errori

I 98 errori mypy erano distribuiti come segue:

| Codice | Numero | Causa prevalente |
| --- | ---: | --- |
| `type-arg` | 7 | Parametri mancanti di dict, list e Callable |
| `no-untyped-def` | 3 | Argomenti privi di annotazione |
| `operator` | 8 | Metriche opzionali non ristrette dopo il controllo di finitezza |
| `arg-type` | 9 | Espressioni ORM e firme middleware/handler |
| `assignment` | 21 | PATCH opzionali, riuso di variabili tra entità diverse, UUID/stringa e config |
| `call-overload` | 22 | Firma SQLModel di `Field(sa_type=DateTime(timezone=True))` |
| `attr-defined` | 6 | Colonne ORM interpretate come UUID Python |
| `no-any-return` | 14 | Aggiornamento CRUD generico, middleware e frontiere JSON NOMAD |
| `union-attr` | 5 | Colonne datetime opzionali e contenitori eterogenei |
| `no-redef` | 1 | Variabile del gruppo riutilizzata con tipo incompatibile |
| `import-untyped` | 1 | Stub PyYAML mancanti |
| `misc` | 1 | Ereditarietà dal Dumper non tipizzato |

I cinque TS2307 riguardavano URL browser assoluti `/src/lib/...`, non file
mancanti. Vite li serve correttamente, mentre TypeScript tentava di risolverli
come import letterali dal filesystem. Gli altri casi nello stesso test già
usavano variabili locali per separare URL runtime e tipi del modulo.

## 3. Correzioni al typing

- `sqlmodel.col()` rende esplicite le espressioni SQL per `in_`, `distinct`,
  ordinamento e join, mantenendo gli stessi predicati e lo stesso ordine.
- `_apply_update` ora usa un TypeVar limitato a SQLModel, conservando il tipo
  concreto restituito. Session, Connection e Iterable[UUID] descrivono gli
  argomenti effettivi degli helper esistenti.
- Il controllo `_finite` mantiene identico corpo e usa TypeGuard per il
  narrowing delle metriche opzionali. Nessuna soglia, formula o regola di
  classificazione scientifica è stata modificata.
- Un TypedDict descrive le tre voci del dizionario interno di aggregazione
  NOMAD: set per supplier/purity e list per amounts. Non è un modello API,
  un modello persistito o una nuova rappresentazione dei dati.
- Variabili locali distinte evitano inferenze incompatibili tra solventi,
  soluti, record esistenti e DTO in ingresso. Algoritmi, mutazioni e transazioni
  rimangono gli stessi.
- `RequestResponseEndpoint` sostituisce il Callable incompleto del middleware.
  Due cast sono limitati alla registrazione degli handler Starlette: il dispatch
  per classe di eccezione garantisce l'argomento specifico delle funzioni già
  registrate. I cast non introducono wrapper o cambiano il dispatch.
- Le frontiere JSON NOMAD mantengono il contratto del token stringa e dell'oggetto
  status. Il cast locale dello status documenta l'envelope di successo NOMAD;
  non aggiunge una validazione runtime delle risposte anomale del provider.
  Any rimane circoscritto ai payload JSON/YAML eterogenei già esistenti, non è
  usato per cancellare i tipi degli oggetti ORM.
- Il ConfigDict ridondante è stato sostituito dal dizionario letterale nativo
  equivalente; il relativo import inutilizzato è stato eliminato.

### Compatibilità SQLModel: eccezioni locali motivate

Non sono stati modificati strictness, esclusioni o configurazioni mypy/Ruff.
Sono state documentate due incompatibilità specifiche, senza cambiare i modelli:

1. Dieci override dei modelli PATCH consentono None dove il modello base di
   creazione richiede un valore. Sono annotati con `ignore[assignment]` sulla
   singola dichiarazione; il precedente ignore sull'email resta invariato.
   Modificare i tipi/default per soddisfare la sostituibilità nominale avrebbe
   alterato la validazione delle richieste parziali o richiesto duplicazione dei
   modelli.
2. Ventidue chiamate Field ricevono `ignore[call-overload]`; un ulteriore ignore
   preesistente non specifico è stato ristretto allo stesso codice. SQLModel
   0.0.31 annota `sa_type` come classe, ma il suo percorso runtime passa anche
   istanze a SQLAlchemy. Le istanze DateTime sono necessarie a conservare
   `timezone=True`; sostituirle con la classe avrebbe cambiato il DDL.

In totale il file contiene 23 eccezioni `call-overload` e 11 `assignment`, di cui
una assignment preesistente. I 32 errori iniziali appartenenti a queste due
compatibilità sono delimitati e motivati, non trasformati in un'esclusione di
file. Gli altri 66 errori sono stati eliminati tramite typing, narrowing,
annotazioni native, nomi locali appropriati e stub. Il controllo strict copre
sempre tutti i 45 file originariamente controllati.

## 4. File modificati e formattazione

Modifiche di typing, con eventuale formattazione Ruff negli stessi file:

- `backend/app/models.py`, `crud.py`, `main.py`, `core/db.py`;
- `backend/app/services/quality.py`, `source_store.py`, `nomad.py`;
- `backend/app/api/routes/export.py`, `nomad.py`, `planes.py`, `processes.py`,
  `results.py`, `state.py`, `zip_explorer.py`.

Modifiche **esclusivamente di formattazione**, confermate confrontando gli AST
prima/dopo: `backend/app/services/zip_explorer.py` e `zip_import.py`.

Ulteriori file: `frontend/tests/pdf-roundtrip.spec.ts`, `backend/pyproject.toml`,
`uv.lock`, `docs/OPERATIONS.md` e questo report. Nessun altro file frontend,
configurazione Vite/Playwright/tsconfig, client generato o test è stato cambiato.

Nel test PDF i cinque URL sono ora variabili locali dentro `page.evaluate`,
seguendo il pattern dei casi esistenti. Restano gli stessi import browser reali,
i commenti `@vite-ignore` e i tipi `typeof import("@/…")`. Nessuna assertion,
fixture, migrazione PDF o serializzazione è stata cambiata.

## 5. Dipendenze

Aggiunto soltanto **types-PyYAML**, gruppo dev, bloccato alla versione
6.0.12.20261220. Fornisce gli stub consolidati mancanti per il Dumper esistente.
La dipendenza runtime PyYAML resta 6.0.3. Nessun pacchetto runtime è stato
aggiornato: i relativi blocchi del lockfile coincidono con quelli iniziali.
La revisione del formato del lock passa da 3 a 5 per il tool uv usato;
`uv lock --check --offline` passa. Nessuna nuova dipendenza frontend.

## 6. Validazione funzionale e di compatibilità

Ambiente: `/tmp/plains-fix05-ivjf4ga2/`, copie `before` e `after` senza `.env*`,
workbench o credenziali personali. PostgreSQL 18 temporaneo con tmpfs e database
separati per backend e browser. Gli import Python sono stati verificati sulle
copie effettive, senza affidarsi al pacchetto editable del checkout. NOMAD usa
mock e URL locali non reali. Nessun test contro il database di sviluppo.

| Esecuzione / verifica | Risultato |
| --- | --- |
| Backend non-integration completo, run finale | **664 pass**, 8 warning |
| Regressioni schema WO-FIX-02 e collisioni WO-FIX-03, selezione separata | **20 pass** |
| Frontend unitario completo | **250 pass**, 0 fail |
| Concentrazione WO-FIX-01, selezione separata | **44 pass** |
| Test PDF nel browser, run separato | **5 pass**, incluso setup |
| GUI WO-FIX-04 + PDF, selezione successiva | **49 pass**, incluso setup |
| Browser con backend reale | **16 pass**, zero retry |
| Build frontend | **PASS**, avviso preesistente sui chunk grandi |
| Lint del test PDF modificato | **PASS** |
| OpenAPI prima/dopo | Identico, **74 percorsi** |
| DDL PostgreSQL, indici e default client prima/dopo | Identici, **34 tabelle** |

I 16 casi reali coprono autenticazione, persistenza, creazione di esperimenti,
import/download/append, analisi, correzioni scientifiche, preparazione NOMAD e
tema. Il log registra un solo login riuscito e zero HTTP 429. I casi PDF sono i
quattro scenari originali, più il setup; non sono stati aggiunti test per
incrementare artificialmente il conteggio. Le selezioni e i run distinti non
sono sommati come se fossero una singola suite.

Due run preparatori della suite backend avevano già 664 pass ma 73 warning:
la causa aggiuntiva era la chiave sintetica dell'harness, lunga 31 byte. È stata
corretta esclusivamente nella configurazione temporanea, senza cambiare test,
segreti applicativi o controlli di sicurezza. Il run finale torna agli 8 warning
attesi. I warning rimasti riguardano fixture transazionali, test dei placeholder
e un token deliberatamente firmato con una chiave errata.

Le costanti numeriche, stringa e booleane dei servizi NOMAD e quality coincidono
con quelle iniziali; le modifiche a quei servizi sono state anche revisionate
rispetto alla copia precedente. L'uguaglianza di OpenAPI/DDL è evidenza specifica
di compatibilità, non una pretesa di dimostrare tutti i possibili comportamenti.

## 7. Limiti e problemi ulteriori

Il controllo aggiuntivo **ty** non è un criterio elencato nell'accettazione di
WO-FIX-05, ma è presente in `backend/scripts/lint.sh`. Sul codice prima/dopo,
con lo stesso interprete e gli stub disponibili, passa da **54 a 29 diagnostiche**.
Restano le incompatibilità con le istanze DateTime e annotazioni in autenticazione,
parsing multipart e costruzione di dizionari NOMAD. Una compatibilità DateTime
prima coperta da un ignore generico è ora visibile a ty dopo il restringimento
dell'ignore mypy. Non è stato indebolito ty né esteso il lavoro per renderlo verde.
**Lo script lint combinato rimane quindi non verde**, anche se tutti i controlli
richiesti di mypy, Ruff e TypeScript passano.

Non è stato riprodotto un nuovo difetto applicativo nelle verifiche eseguite.
Non sono state introdotte nuove regole di validazione scientifica, gestione delle
risposte NOMAD anomale o semantiche di persistenza. Non si certificano SSO o NOMAD
reali, ogni budget fuzz o tutti i browser: non sono stati eseguiti. La CI remota
non è stata avviata.

## 8. Preservazione e artefatti

WO-FIX-01 è protetto da sorgenti invariati e dai 44 test mirati; WO-FIX-02/03
dalle 20 regressioni e dalla suite completa. Nei due file già modificati,
`core/db.py` e `services/nomad.py`, le modifiche WO-FIX-05 sono typing e
formattazione: DDL di upgrade, modello scientifico, isolamento e creazione ZIP
senza sovrascritture sono preservati. La documentazione operativa è stata estesa;
le parti precedenti sono conservate. I file di test/configurazione/fixture
WO-FIX-04 restano identici, con 49 casi GUI/PDF e 16 integrazioni verificate.

I digest dei **49 file di workbench** coincidono con quelli iniziali. Nessuna
migrazione, scrittura sul database reale o modifica di archivi reali. Nessun
ulteriore work order avviato.

Artefatti locali in `/tmp/plains-fix05-ivjf4ga2/`: log `*-before.log`,
`*-final.log`, `static-status.json`, `browser-status.json`, `schema-before.json`,
`schema-after.json`, `wo5-backend.diff`, `modified-backend.json`, `pdf-first.log`,
`gui-pdf.log`, `browser-integration.log`, log delle regressioni e del build.
I dump di schema contengono solo metadati generati su configurazione sintetica,
non righe del database. I log non sono aggiunti al repository.

Il container PostgreSQL temporaneo è stato verificato tramite la sua etichetta,
fermato e rimosso automaticamente da `--rm`; nessun volume di sviluppo coinvolto.
