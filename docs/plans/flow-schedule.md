# Una pianificazione comune per le letture LEDM

Il «da fare dopo» del lotto 7 (`design/proposte-ux/PIANO-LOTTI.md`, nota del 2026-12-15): `maintenance::Known` ripete in piccolo i conti di `ledm::Readings`. Tutti e due tengono, per stampante, gli intoppi di fila, la pausa che cresce con `Backoff` e l'ultimo tentativo per la pausa del pulsante Riprova/Aggiorna. Questo piano li porta in un tipo solo, `schedule::Schedule`, senza cambiare quello che l'app fa.

È anche il primo dei due lotti di congelamento di flow 0.5.6: gira con il motore fermo, e un `[!]` di tipo motore fa ripartire il conteggio.

**Com'è oggi:**
- `ledm::Reading` ha `next_read`, `last_attempt` (un `Instant`, messo anche quando la voce nasce in `woke`) e `hitches`. Dopo una risposta rilegge a `now + FRESH` (o `MISSING_FRESH`); dopo un intoppo aspetta `backoff.wait(hitches)`, ma una pausa più lunga già in corso (quella del risveglio) resta; `woke` allunga la pausa a `now + FRESH` se è più corta. Una risposta partita prima di un risveglio azzera solo gli intoppi e lascia la pausa (`finish`, ramo `Ok(_) if r.wakes != started.wakes`).
- `maintenance::Known` ha `next_try`, `last_attempt` (un `Option<Instant>`) e `hitches`. Dopo una risposta `next_try = now` (la freschezza sta nei dettagli); dopo un intoppo `next_try = now + backoff.wait(hitches)` e il motivo restituito è `Waiting { retry_in: backoff.wait(hitches) }`; `hitch` non segna un tentativo; `forget` azzera intoppi e pausa; `pause` dice la pausa che resta solo se ci sono intoppi; `cached` con un Aggiorna troppo ravvicinato e senza dettagli restituisce l'attesa che manca (`last_attempt + manual_gap - now`, zero senza tentativi).
- I test esistenti dei due moduli (`ledm::tests`, `maintenance::tests`, dentro gli stessi file) leggono e scrivono quei campi.
- `stall::Stalls` (la stampa IPP) ha conti suoi e resta com'è.

**Decisioni di questo piano:**
- `Schedule` sta in un modulo nuovo, `src-tauri/src/schedule.rs`, con i test in `src-tauri/src/schedule_tests.rs`, agganciato in `lib.rs` con `#[cfg(test)] mod schedule_tests;` come gli altri `*_tests.rs`. Finché `schedule.rs` non c'è il crate non compila nei test: è il rosso atteso dei criteri.
- L'interfaccia, tutta `pub(crate)`, con l'ora data da chi chiama (niente `Instant::now()` dentro `Schedule`):
  - `Schedule::new(now: Instant) -> Schedule`: nessun intoppo, nessun tentativo, lettura dovuta da `now`;
  - `due(&self, now: Instant) -> bool`: `now` è arrivato alla fine della pausa;
  - `hitches(&self) -> u32`;
  - `pause(&self, now: Instant) -> Option<Duration>`: la pausa che resta, solo se ci sono intoppi;
  - `attempt(&mut self, now: Instant)`: segna l'ultimo tentativo;
  - `manual_ok(&self, now: Instant, gap: Duration) -> bool` e `manual_wait(&self, now: Instant, gap: Duration) -> Duration` (quanto manca, saturando a zero; zero senza tentativi);
  - `hitch(&mut self, now: Instant, backoff: &Backoff) -> Duration`: conta l'intoppo, porta la fine della pausa a `now + backoff.wait(n)` se è più tardi di quella che c'è, non segna un tentativo, restituisce sempre `backoff.wait(n)`;
  - `answered(&mut self, now: Instant, fresh: Duration)`: zero intoppi, lettura dovuta da `now + fresh`;
  - `clear_hitches(&mut self)`: zero intoppi, la pausa resta;
  - `hold_until(&mut self, at: Instant)`: la fine della pausa va ad `at` se è più tardi, senza contare intoppi;
  - `reset(&mut self, now: Instant)`: zero intoppi, lettura dovuta da `now`; l'ultimo tentativo resta.
- Una pausa più lunga già in corso resta sempre, anche in `Maintenance`: con `Backoff::wait` che non cala mai è lo stesso comportamento di oggi.
- `Ask` e `Backoff` restano in `stall.rs`.

## Task
- [x] T1 — `Schedule`: intoppi, pausa e Riprova in un tipo solo | tipo: form | file: src-tauri/src/schedule.rs, src-tauri/src/schedule_tests.rs, src-tauri/src/lib.rs, src-tauri/src/ledm.rs, src-tauri/src/maintenance.rs | dipende da: -
  - AC1: QUANDO si crea una `Schedule` con `Schedule::new(now)` IL SISTEMA DEVE darla da leggere subito (`due(now)` è `true`), senza intoppi (`hitches()` è `0`), senza pausa (`pause(now)` è `None`) e con il Riprova libero (`manual_ok(now, gap)` è `true`, `manual_wait(now, gap)` è zero) → verifica: test `a_new_schedule_is_due_at_once`
  - AC2: QUANDO capita l'n-esimo intoppo di fila con `hitch(now, &backoff)` IL SISTEMA DEVE contarlo, restituire `backoff.wait(n)`, non dare la lettura prima di `now + backoff.wait(n)` (`due` è `false` prima, `true` da lì) e dire la pausa che resta in `pause`; SE una pausa più lunga è già in corso (da `hold_until`) IL SISTEMA DEVE tenerla → verifica: test `a_hitch_pauses_with_the_backoff_and_keeps_a_longer_pause`
  - AC3: QUANDO arriva una risposta con `answered(now, fresh)` IL SISTEMA DEVE azzerare gli intoppi e dare la lettura di nuovo da `now + fresh`, senza pausa in `pause` anche prima di allora → verifica: test `an_answer_resets_the_hitches_and_waits_until_fresh`
  - AC4: QUANDO è stato segnato un tentativo con `attempt(at)` IL SISTEMA DEVE dire `manual_ok(now, gap)` `false` e `manual_wait(now, gap)` uguale a `at + gap - now` prima di `at + gap`, e `true` e zero da lì; un `hitch` non segna un tentativo → verifica: test `a_manual_ask_waits_the_gap_after_the_last_attempt`
  - AC5: QUANDO si chiede di non leggere fino a un'ora con `hold_until(at)` IL SISTEMA DEVE allungare la pausa fino ad `at` se è più corta, lasciarla com'è se è più lunga, e non contare un intoppo → verifica: test `holding_lengthens_a_shorter_pause_only`
  - AC6: QUANDO si azzera con `reset(now)` IL SISTEMA DEVE togliere intoppi e pausa (`due(now)` è `true`) e lasciare l'ultimo tentativo; QUANDO si chiama `clear_hitches()` IL SISTEMA DEVE togliere solo gli intoppi e lasciare la pausa → verifica: test `reset_clears_the_pause_and_clear_hitches_keeps_it`
  - `ledm::Reading` tiene `last`, `missing`, `since` e `wakes`, e al posto di `next_read`, `last_attempt` e `hitches` una `Schedule`. `woke` su una voce nuova la crea con `Schedule::new(now)` e `attempt(now)`, come oggi, così il Riprova subito dopo un risveglio aspetta `manual_gap`; poi `hold_until(now + FRESH)` se LEDM c'è. In `finish`: risposta → `answered(now, FRESH)`, LEDM assente → `answered(now, MISSING_FRESH)`, risposta partita prima del risveglio → `clear_hitches()`, intoppo → `hitch`, intoppo partito prima del risveglio → niente; in tutti i casi `attempt(now)` come oggi.
  - `maintenance::Known` tiene `details` e `silent`, e al posto di `next_try`, `last_attempt` e `hitches` una `Schedule`. `finish` con tutto letto usa `answered(now, Duration::ZERO)`, con un intoppo `hitch`; `hitch` usa `Schedule::hitch`; `forget` usa `reset`; `pause` legge `Schedule::pause`; `cached` usa `due`, `manual_ok` e `manual_wait`; nel ramo automatico durante la pausa l'attesa restituita è `pause(now).unwrap_or(Duration::ZERO)`, uguale a oggi perché in `Maintenance` la pausa c'è solo con intoppi.
  - Nei test esistenti di `ledm.rs` e `maintenance.rs` cambiano solo le righe che leggono o scrivono i campi tolti, con i metodi di `Schedule` (per esempio `.schedule.hitches()`, `.schedule.reset(Instant::now())`, `.schedule.due(t)`); dove un test confronta la fine della pausa come `Instant` (per esempio `next_read == awake + FRESH`) usa un accessor `#[cfg(test)] fn due_at(&self) -> Instant`, e per rimettere "nessun tentativo" un altro metodo `#[cfg(test)]` piccolo. Nomi dei test, scenari e asserzioni restano quelli di oggi.
  - Commenti in italiano come nel resto del codice Rust. Nessun cambio a `stall.rs`, al frontend e ai comandi Tauri.
  - La suite `rust` (tutti i test del crate, quelli di `ledm` e `maintenance` compresi) gira a ogni giro e deve essere verde a fine task.
  - screenshot toccati: nessuno
  - test modificabili: src-tauri/src/ledm.rs, src-tauri/src/maintenance.rs

## Autorizzazioni
- commit su branch: sì
- push branch claude/flow-schedule: no
- PR / merge / release: no

## Domande aperte
- Nessuna.
