//! Il calendario delle letture di una stampante (T1): intoppi di fila,
//! pausa e pulsante Riprova in un tipo solo, `Schedule`, che usano sia
//! `ledm::Reading` sia `maintenance::Known`.
//!
//! - `Schedule::new(now)`: da leggere subito, senza intoppi né pausa, con il
//!   Riprova libero;
//! - `hitch(now, &backoff)`: un intoppo in più, si aspetta `backoff.wait(n)`
//!   (o la pausa più lunga già in corso);
//! - `answered(now, fresh)`: niente intoppi, si rilegge da `now + fresh`, e
//!   l'attesa del valore fresco non è una pausa;
//! - `attempt(at)`: l'ultimo tentativo finito, per la pausa del Riprova;
//! - `hold_until(at)`: niente letture prima di `at` (allunga solo);
//! - `reset(now)` toglie intoppi e pausa, `clear_hitches()` solo gli intoppi.
//!
//! Tutto è puro: gli istanti si costruiscono a mano, senza attese vere.

use std::time::{Duration, Instant};

use crate::schedule::Schedule;
use crate::stall::Backoff;

/// Tempi corti e diversi tra loro, per riconoscerli nelle asserzioni.
const QUICK: Backoff = Backoff {
    first: Duration::from_millis(40),
    max: Duration::from_millis(100),
    manual_gap: Duration::from_millis(20),
};

const GAP: Duration = Duration::from_millis(20);

fn ms(n: u64) -> Duration {
    Duration::from_millis(n)
}

#[test]
fn a_new_schedule_is_due_at_once() {
    let t0 = Instant::now();
    let s = Schedule::new(t0);
    assert!(s.due(t0), "una voce nuova si legge subito");
    assert!(s.due(t0 + ms(1)));
    assert_eq!(s.hitches(), 0);
    assert_eq!(s.pause(t0), None);
    assert!(s.manual_ok(t0, GAP), "il Riprova è libero");
    assert_eq!(s.manual_wait(t0, GAP), Duration::ZERO);
}

#[test]
fn a_hitch_pauses_with_the_backoff_and_keeps_a_longer_pause() {
    let t0 = Instant::now();
    let mut s = Schedule::new(t0);

    // Primo intoppo: 40 ms
    assert_eq!(s.hitch(t0, &QUICK), QUICK.wait(1));
    assert_eq!(s.hitches(), 1);
    assert!(!s.due(t0));
    assert!(!s.due(t0 + ms(39)));
    assert!(s.due(t0 + ms(40)));
    assert_eq!(s.pause(t0), Some(ms(40)));
    assert_eq!(s.pause(t0 + ms(10)), Some(ms(30)));
    assert_eq!(s.pause(t0 + ms(40)), None, "la pausa è finita");

    // Secondo intoppo di fila, alla fine della pausa: 80 ms
    let t1 = t0 + ms(40);
    assert_eq!(s.hitch(t1, &QUICK), QUICK.wait(2));
    assert_eq!(s.hitches(), 2);
    assert!(!s.due(t1 + ms(79)));
    assert!(s.due(t1 + ms(80)));
    assert_eq!(s.pause(t1), Some(ms(80)));

    // Terzo: il tetto di 100 ms
    let t2 = t1 + ms(80);
    assert_eq!(s.hitch(t2, &QUICK), QUICK.wait(3));
    assert_eq!(s.hitches(), 3);
    assert!(!s.due(t2 + ms(99)));
    assert!(s.due(t2 + ms(100)));

    // Una pausa più lunga già in corso resta: l'intoppo la conta ma non
    // la accorcia
    let mut held = Schedule::new(t0);
    held.hold_until(t0 + ms(500));
    held.hitch(t0, &QUICK);
    assert_eq!(held.hitches(), 1);
    assert!(!held.due(t0 + ms(40)), "la pausa più lunga non si accorcia");
    assert!(!held.due(t0 + ms(499)));
    assert!(held.due(t0 + ms(500)));
    assert_eq!(held.pause(t0 + ms(40)), Some(ms(460)));
}

#[test]
fn an_answer_resets_the_hitches_and_waits_until_fresh() {
    let t0 = Instant::now();
    let mut s = Schedule::new(t0);
    s.hitch(t0, &QUICK);
    s.hitch(t0, &QUICK);
    assert_eq!(s.hitches(), 2);

    let t1 = t0 + ms(10);
    s.answered(t1, ms(300));
    assert_eq!(s.hitches(), 0);
    assert!(!s.due(t1), "il valore è fresco");
    assert!(!s.due(t1 + ms(299)));
    assert!(s.due(t1 + ms(300)));
    assert_eq!(s.pause(t1), None, "aspettare un valore fresco non è una pausa");
    assert_eq!(s.pause(t1 + ms(100)), None);

    // Dopo la risposta il prossimo intoppo riparte dal primo
    let t2 = t1 + ms(300);
    assert_eq!(s.hitch(t2, &QUICK), QUICK.wait(1));
    assert_eq!(s.hitches(), 1);

    // Con `fresh` zero si rilegge subito
    let mut now_due = Schedule::new(t0);
    now_due.hitch(t0, &QUICK);
    now_due.answered(t1, Duration::ZERO);
    assert!(now_due.due(t1));
    assert_eq!(now_due.pause(t1), None);
}

#[test]
fn a_manual_ask_waits_the_gap_after_the_last_attempt() {
    let t0 = Instant::now();
    let mut s = Schedule::new(t0);
    let at = t0 + ms(5);
    s.attempt(at);

    assert!(!s.manual_ok(at, GAP));
    assert_eq!(s.manual_wait(at, GAP), GAP);
    assert!(!s.manual_ok(at + ms(15), GAP));
    assert_eq!(s.manual_wait(at + ms(15), GAP), ms(5));
    assert!(s.manual_ok(at + GAP, GAP));
    assert_eq!(s.manual_wait(at + GAP, GAP), Duration::ZERO);
    assert!(s.manual_ok(at + ms(100), GAP));
    assert_eq!(s.manual_wait(at + ms(100), GAP), Duration::ZERO);

    // Un nuovo tentativo sposta la pausa del Riprova
    let later = at + ms(50);
    s.attempt(later);
    assert!(!s.manual_ok(later + ms(10), GAP));
    assert_eq!(s.manual_wait(later + ms(10), GAP), ms(10));

    // Un intoppo non è un tentativo: il Riprova resta libero
    let mut hitched = Schedule::new(t0);
    hitched.hitch(t0, &QUICK);
    assert!(hitched.manual_ok(t0, GAP));
    assert_eq!(hitched.manual_wait(t0, GAP), Duration::ZERO);
}

#[test]
fn holding_lengthens_a_shorter_pause_only() {
    let t0 = Instant::now();

    // Senza pausa: si aspetta fino ad `at`
    let mut s = Schedule::new(t0);
    s.hold_until(t0 + ms(200));
    assert_eq!(s.hitches(), 0, "tenere in pausa non è un intoppo");
    assert!(!s.due(t0 + ms(199)));
    assert!(s.due(t0 + ms(200)));
    assert_eq!(s.pause(t0), Some(ms(200)));

    // Una pausa più corta (un intoppo da 40 ms) si allunga
    let mut short = Schedule::new(t0);
    short.hitch(t0, &QUICK);
    short.hold_until(t0 + ms(200));
    assert_eq!(short.hitches(), 1);
    assert!(!short.due(t0 + ms(40)));
    assert!(short.due(t0 + ms(200)));
    assert_eq!(short.pause(t0 + ms(40)), Some(ms(160)));

    // Una pausa più lunga resta com'è
    let mut long = Schedule::new(t0);
    long.hold_until(t0 + ms(300));
    long.hold_until(t0 + ms(100));
    assert!(!long.due(t0 + ms(100)));
    assert!(!long.due(t0 + ms(299)));
    assert!(long.due(t0 + ms(300)));
    assert_eq!(long.pause(t0), Some(ms(300)));
    assert_eq!(long.hitches(), 0);
}

#[test]
fn reset_clears_the_pause_and_clear_hitches_keeps_it() {
    let t0 = Instant::now();

    // `reset`: niente intoppi né pausa, l'ultimo tentativo resta
    let mut s = Schedule::new(t0);
    s.attempt(t0);
    s.hitch(t0, &QUICK);
    s.hitch(t0, &QUICK);
    s.hold_until(t0 + ms(500));
    let t1 = t0 + ms(5);
    s.reset(t1);
    assert_eq!(s.hitches(), 0);
    assert!(s.due(t1), "dopo reset si legge subito");
    assert_eq!(s.pause(t1), None);
    assert!(!s.manual_ok(t1, GAP), "l'ultimo tentativo resta");
    assert_eq!(s.manual_wait(t1, GAP), ms(15));

    // `clear_hitches`: via gli intoppi, la pausa resta
    let mut c = Schedule::new(t0);
    c.hitch(t0, &QUICK);
    c.hitch(t0, &QUICK);
    let pause = c.pause(t0);
    assert_eq!(pause, Some(QUICK.wait(2)));
    c.clear_hitches();
    assert_eq!(c.hitches(), 0);
    assert_eq!(c.pause(t0), pause, "la pausa resta");
    assert!(!c.due(t0 + ms(79)));
    assert!(c.due(t0 + ms(80)));

    // Il prossimo intoppo riparte dal primo
    assert_eq!(c.hitch(t0 + ms(80), &QUICK), QUICK.wait(1));
    assert_eq!(c.hitches(), 1);
}
