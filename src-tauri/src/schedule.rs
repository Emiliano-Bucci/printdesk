//! Il calendario delle letture di una stampante: intoppi di fila, pausa e
//! pulsante Riprova in un tipo solo, per `ledm::Reading` e
//! `maintenance::Known`. L'ora la dà chi chiama: le prove la scelgono senza
//! aspettare.

use std::time::{Duration, Instant};

use crate::stall::Backoff;

#[derive(Clone, Copy, Debug)]
pub(crate) struct Schedule {
    /// Prima di allora i giri automatici non rileggono
    next: Instant,
    /// L'attesa fino a `next` è una pausa (intoppo, `hold_until`) e non solo
    /// il tempo di un valore fresco
    held: bool,
    /// Intoppi di fila
    hitches: u32,
    /// L'ultimo tentativo finito (per la pausa del pulsante Riprova)
    last_attempt: Option<Instant>,
}

impl Schedule {
    /// Da leggere subito, senza intoppi né pausa, con il Riprova libero.
    pub(crate) fn new(now: Instant) -> Self {
        Schedule {
            next: now,
            held: false,
            hitches: 0,
            last_attempt: None,
        }
    }

    /// Un giro automatico rilegge adesso?
    pub(crate) fn due(&self, now: Instant) -> bool {
        now >= self.next
    }

    /// Intoppi di fila (solo nelle prove: l'app usa `pause` e `hitch`).
    #[cfg(test)]
    pub(crate) fn hitches(&self) -> u32 {
        self.hitches
    }

    /// La pausa che resta (dopo un intoppo o `hold_until`), se c'è. L'attesa
    /// di un valore fresco non è una pausa.
    pub(crate) fn pause(&self, now: Instant) -> Option<Duration> {
        (self.held && now < self.next).then(|| self.next - now)
    }

    /// Un intoppo in più: si aspetta `backoff.wait(n)`, o la pausa più lunga
    /// già in corso. Restituisce `backoff.wait(n)`.
    pub(crate) fn hitch(&mut self, now: Instant, backoff: &Backoff) -> Duration {
        self.hitches += 1;
        let wait = backoff.wait(self.hitches);
        self.next = self.next.max(now + wait);
        self.held = true;
        wait
    }

    /// Una risposta: niente intoppi, si rilegge da `now + fresh`.
    pub(crate) fn answered(&mut self, now: Instant, fresh: Duration) {
        self.hitches = 0;
        self.next = now + fresh;
        self.held = false;
    }

    /// L'ultimo tentativo è finito ad `at`.
    pub(crate) fn attempt(&mut self, at: Instant) {
        self.last_attempt = Some(at);
    }

    /// Niente letture automatiche prima di `at`: allunga solo, e non è un
    /// intoppo.
    pub(crate) fn hold_until(&mut self, at: Instant) {
        if at > self.next {
            self.next = at;
            self.held = true;
        }
    }

    /// Via intoppi e pausa: si rilegge subito. L'ultimo tentativo resta.
    pub(crate) fn reset(&mut self, now: Instant) {
        self.hitches = 0;
        self.next = now;
        self.held = false;
    }

    /// Via solo gli intoppi: la pausa resta.
    pub(crate) fn clear_hitches(&mut self) {
        self.hitches = 0;
    }

    /// Il Riprova può partire: almeno `gap` dall'ultimo tentativo.
    pub(crate) fn manual_ok(&self, now: Instant, gap: Duration) -> bool {
        self.last_attempt.is_none_or(|at| now >= at + gap)
    }

    /// Quanto manca perché il Riprova possa partire (zero se può già).
    pub(crate) fn manual_wait(&self, now: Instant, gap: Duration) -> Duration {
        self.last_attempt
            .map_or(Duration::ZERO, |at| (at + gap).saturating_duration_since(now))
    }

    /// Da quando un giro automatico rilegge (solo nelle prove).
    #[cfg(test)]
    pub(crate) fn due_at(&self) -> Instant {
        self.next
    }

    /// Come se non ci fosse mai stato un tentativo (solo nelle prove).
    #[cfg(test)]
    pub(crate) fn forget_attempt(&mut self) {
        self.last_attempt = None;
    }

    /// La pausa finisce adesso, gli intoppi restano (solo nelle prove).
    #[cfg(test)]
    pub(crate) fn end_pause(&mut self, now: Instant) {
        self.next = now;
    }
}
