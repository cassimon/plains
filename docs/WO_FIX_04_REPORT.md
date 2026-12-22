# PLAINS — WO-FIX-04: affidabilità e riproducibilità dei test

Data: 21 dicembre 2026. Branch: `matteo/development`. Riferimento: `4a6d753`;
le modifiche locali dei WO-FIX-01–03 sono state preservate.

## Diagnosi verificata e cause

- Nei test di pagine, loop e autenticazione un catch-all registrato per ultimo
  oscurava gli handler specifici: Playwright cerca gli handler in ordine inverso.
  Anche i catch-all registrati correttamente restituivano `200 {}` a richieste
  sconosciute. Il random-walk ignorava inoltre alcuni errori di rete e non rendeva
  bloccanti errori JavaScript/console raccolti dal proprio observer.
- Il setter Keycloak modificava memoria JavaScript dopo il caricamento. Un
  successivo `goto` la azzerava; `storageState` non serializza quel singleton.
  L'assenza di loop o il redirect al login potevano quindi essere falsi positivi.
- Dati vuoti, vecchi campi camelCase e le route ritirate `/materials` e
  `/solutions` non dimostravano l'esercizio dei workflow dichiarati.
- `import-smoke` leggeva un ZIP da `workbench/`, non versionato.
- La fixture reale richiedeva un login per test: oltre dieci richieste al minuto
  incontravano il limite applicativo di `login.py`. Sessioni concorrenti sullo
  stesso account potevano anche interferire nella riconciliazione degli snapshot.
- Il buffering riguardava l'harness esterno, che non drenava le pipe dei server;
  non richiedeva modifiche al logging dell'applicazione.

## Correzioni e file interessati

- `frontend/tests/utils/mockApi.ts`: dati sintetici normalizzati, letture
  esplicite, acknowledgement circoscritti alle scritture previste, fallback HTTP
  501 e assertion finale sulle richieste inattese. I mock non simulano un database.
- `frontend/tests/auth.setup.ts`, `plains-auth.spec.ts`: token sintetico prima del
  boot tramite hook esistente; verifica delle chiamate effettive a users/me e
  bulk, accesso/reload autenticato e ricezione effettiva del 401 con bearer token.
- `frontend/tests/plains-infinite-loops.spec.ts`, `plains-pages.spec.ts`:
  processi, esperimenti, risultati e canvas popolati; contenuti visibili e
  idratazione verificati; NotFound esplicito sulle due route ritirate. Il
  controllo di responsività non dipende più da una soglia hardware di 100 ms.
- `frontend/tests/experiment-processing-times.spec.ts`: stesso helper rigoroso,
  preservando i tre casi sui tempi e la fixture specifica del processo.
- `frontend/tests/plains-random-walk.spec.ts`: conserva seed, passi e scenari;
  boot autenticato verificato, errori JavaScript/console non ignorati, richieste
  inattese bloccanti e risposte esplicite
  per le letture di liste, configurazione NOMAD e amministrazione. La risposta
  della lista piani include `owner`, richiesto da `PlanePublic`; la forma compatta
  bulk da sola non soddisfa quel contratto. La fixture
  NOMAD rappresenta un'istanza senza credenziali, senza upload esterni.
- `frontend/tests/integration/global-setup.ts`, `fixtures.ts`: un login backend
  autentico per esecuzione, verifica dell'identità e JWT condiviso. Mancanza del
  setup segnalata esplicitamente; nessun bypass del rate limit.
- `frontend/playwright.config.ts`: integrazione seriale, un worker, zero retry e
  nessun avvio superfluo di Vite quando lo stack è fornito esternamente.
- `frontend/tests/integration/import-smoke.spec.ts`: fixture versionabile,
  verifiche REST su valori/persistenza, download con digest del contenuto atteso,
  append con raddoppio del conteggio e conservazione/unicità degli identificativi.
- `frontend/tests/integration/fixtures/valid_perovskite.zip` e `README.md`: sei
  membri fittizi, ispezionati prima della copia; provenienza e digest documentati.
  Nessun archivio sperimentale reale o dato personale importato.
- `.github/workflows/integration-tests.yml`: il job GUI include anche le spec
  corrette, con zero retry e lo stesso budget fuzz già previsto dalla CI.
- `docs/OPERATIONS.md` e questo report: procedure, isolamento, limiti ed evidenze.

Nessun nuovo test permanente è stato aggiunto per aumentare il conteggio: sono
state rafforzate le assertion dei casi esistenti. Nessuna modifica applicativa,
alle dipendenze, ai modelli, alle API o ai controlli di sicurezza in questo WO.

## Verifiche e riproducibilità

La copia di esecuzione è `/tmp/plains-fix04-9i_qrs9w/clean`, priva di `workbench/`,
`.env*`, credenziali personali e stato di autenticazione preesistente. Le
dipendenze bloccate erano già disponibili dalla preparazione di WO-FIX-01
(Bun 1.4.5, Playwright 1.65.1); non si dichiara una nuova installazione da rete.
PostgreSQL 18 è stato avviato in un container temporaneo con storage tmpfs e
credenziali sintetiche, con database separati per suite backend e browser.
Backend, sorgenti importate e stash puntavano esclusivamente a percorsi temporanei.

Le esecuzioni browser usano `--retries=0`. Il setup GUI viene contato da
Playwright: i run finali delle quattro spec GUI comprendono 44 casi più un setup;
i run dei tempi comprendono tre casi più un setup. I risultati sono riportati
per singola esecuzione, senza sommare selezioni o ripetizioni.

| Suite / verifica | Risultato della singola esecuzione |
| --- | --- |
| Backend non-integration completo (`pytest tests/ --ignore=tests/integration -q`) | **664 pass**, 8 warning |
| Frontend unitario completo (`bun test src/`) | **250 pass**, 0 fail |
| Mock GUI, selezione finale run 1 | **45 pass**, incluso setup |
| Mock GUI, stessa selezione run 2 | **45 pass**, incluso setup |
| Tempi processo, selezione separata run 1 | **4 pass**, incluso setup |
| Tempi processo, stessa selezione run 2 | **4 pass**, incluso setup |
| Backend reale, selezione pertinente run 1 | **14 pass**, 0 retry |
| Backend reale, stessa selezione run 2 | **14 pass**, 0 retry |
| Random-walk completo, budget CI con fixture/observer corretti | **15 pass**, incluso setup, nessun errore JS nei log |
| Replay separato del seed 107332753 (lista piani) | **2 pass**, incluso setup |
| Ripetizione separata del seed 454851043 e dello scenario di otto creazioni | **3 pass**, incluso setup |
| Round-trip PDF nel browser (controllo aggiuntivo) | **5 pass**, incluso setup |
| Type-check frontend `tsconfig.build.json` | **PASS** |
| Type-check mirato dei dieci file di test modificati e config | **PASS** |
| Build frontend | **PASS**, warning Vite sui chunk grandi |
| Biome sui dieci file di test modificati e lint config Playwright | **PASS** |
| Parsing YAML del workflow e `git diff --check` | **PASS** |

I due run reali selezionano `auth`, `persistence`, `create-objects-loops`,
`import-smoke`, `scientific-analysis` e `theme-consistency`. Il secondo ha
registrato **un solo POST di login riuscito e zero risposte HTTP 429** nel log
backend. Il token è stato accettato dai workflow reali, senza modificare il
limite di dieci login/minuto. I run GUI finali includono auth, pagine, loop e
processing-times; il random-walk è una selezione separata con `WALK_COUNT=8`,
`WALK_STEPS=50`, `WALK_FOCUSED_REPEATS=1`, `SPAWN_ROUNDS=8`, mantenendo anche il
caso lungo di 200 passi. Lo scenario strutturato verifica l'incremento effettivo
degli esperimenti nel contesto mock; la persistenza reale è protetta dalle spec
con backend autentico, non dagli acknowledgement mock.

Log separati in `/tmp/plains-fix04-9i_qrs9w/`: `backend-unit.log`,
`frontend-unit.log`, `gui-final1.log`, `gui-final2.log`, `timing-final1.log`,
`timing-final2.log`, `integration-final1.log`, `integration-final2.log`,
`random-final1.log` (prima delle letture mancanti), `random-final2.log`
(nominalmente verde ma con TypeError, non accettato), `random-final3.log`,
`pdf-final.log`, `fuzz-repeat.log`, `fuzz-owner-replay.log`, `negative-js.log`, `typecheck.log`, `typecheck-modified-tests.log`, `build.log` e
log dei controlli negativi. I log sono artefatti locali, non dati da versionare.
La CI remota non è stata eseguita: sono stati verificati il workflow e i suoi
comandi pertinenti localmente.

## Assertion negative e limiti

Tre controlli negativi hanno modificato soltanto la copia temporanea, poi
ripristinata: risposta bulk `200 {}` nel caso popolato → assertion sul nome
`Test Experiment` fallita (setup passato); richiesta aggiunta a un endpoint
inesistente → risposta 501 e assertion sulle richieste inattese fallita (setup
passato). Infine, un'eccezione JavaScript asincrona introdotta nello scenario
strutturato è stata raccolta come `js_error` e ha fatto fallire l'assertion
`Hard errors`, pur lasciando eseguibili le otto creazioni (setup passato).
Tutte e tre le esecuzioni hanno restituito exit code 1, come atteso.
Non sono nuovi test permanenti né passaggi aggiunti al conteggio delle suite.

Il primo run random-walk rigoroso ha prodotto **9 pass e 6 fail**, tutti per
letture legittime non ancora rappresentate: configurazione NOMAD, utenti,
registro upload e lista piani. Sono state aggiunte fixture esplicite dopo aver
verificato i contratti backend, conservando il fallback 501. Un secondo run ha terminato nominalmente **15 pass**, ma l'ispezione del log
ha rilevato due TypeError non bloccanti nel vecchio filtro degli errori del
random-walk: le fixture della lista piani mancavano del campo obbligatorio
`owner`. Questo run **non viene considerato una verifica pulita**. Sono stati
corretti i dati della fixture e l'assertion sugli errori raccolti. Il run completo
con queste correzioni ha prodotto **15 pass senza errori nei log**, ed è riportato
separatamente nella tabella: nessuna somma dei
passaggi dei run precedenti e nessuna esclusione dei casi falliti.

Il type-check richiesto (`tsconfig.build.json`) e quello mirato ai file di test
modificati sono distinti dal controllo aggiuntivo dell'intero `tsconfig.json`:
quest'ultimo segnala cinque TS2307 in `tests/pdf-roundtrip.spec.ts`, per import
runtime `/src/...` non risolti da TypeScript. Il file è identico a HEAD; non è
stato corretto o escluso dalla configurazione del progetto per ottenere un verde.

Le esecuzioni esplorative hanno individuato una fixture canvas di soli 2 pixel,
corretta nei dati di test, e una sovrapposizione di server temporanei: Vite aveva
scelto un'altra porta mentre il readiness check vedeva il vecchio processo.
Le esecuzioni finali usano porte rigide e un unico ciclo di vita dei server.
Il flag browser `VITE_ENABLE_TEST_AUTH=true` non va esportato verso Bun: il suo
hook richiede `window`. Questi problemi di fixture/configurazione/harness sono
separati dai difetti applicativi; nessuna correzione applicativa è stata introdotta.

Non si certificano tutti i test browser del repository, tutti i budget fuzz,
altri browser o Keycloak/NOMAD reali. I test reali selezionati usano JWT emessi dal
backend e l'hook browser già disponibile, non una sessione SSO esterna.
Nessun nuovo bug applicativo è stato accertato nelle selezioni validate.

I digest dei dieci file protetti dei WO precedenti e dei 49 file di `workbench/`
coincidono con quelli acquisiti prima del lavoro. Nessuna scrittura sul database
di sviluppo, migrazione, ricalcolo storico o modifica degli archivi reali.
WO-FIX-05 non avviato.

**Esito finale: PASS nel perimetro di WO-FIX-04.** Le suite richieste e le
selezioni browser dichiarate sono passate, con ripetizioni indipendenti e tre
controlli negativi effettivamente rilevati. Il controllo TypeScript esteso ai
test PDF mantiene i cinque errori preesistenti documentati; non viene dichiarato
PASS. Nessuna instabilità osservata nei gruppi ripetuti; non si estende questa
conclusione a selezioni o ambienti non eseguiti.

Il container PostgreSQL temporaneo, verificato tramite la sua etichetta dedicata,
è stato fermato; `--rm` ne rimuove automaticamente il container e lo storage
sintetico tmpfs. I log di verifica restano nella directory temporanea indicata.
