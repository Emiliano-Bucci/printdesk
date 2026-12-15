//! Quando la stampa (IPP) smette di rispondere, l'app smette di insistere.
//!
//! Una richiesta IPP scaduta lascia sulla OfficeJet una connessione che il
//! suo server non chiude (vedi `http::client_builder`), e ogni tentativo in
//! più può occupare l'ultimo posto libero. Dopo un tempo scaduto quindi le
//! richieste IPP a quella stampante non partono per un po', e l'attesa
//! raddoppia a ogni nuovo tempo scaduto, fino a un tetto. Basta una risposta
//! qualsiasi (o un rifiuto della connessione: la stampante si è riavviata)
//! perché tutto riparta normale.

use std::collections::HashMap;
use std::sync::{Mutex, MutexGuard};
use std::time::{Duration, Instant};

/// I tempi dell'attesa (i test li accorciano).
#[derive(Debug, Clone, Copy)]
pub(crate) struct Backoff {
    /// Attesa dopo il primo tempo scaduto; poi raddoppia
    pub(crate) first: Duration,
    /// Tetto dell'attesa
    pub(crate) max: Duration,
    /// Un tentativo chiesto a mano (pulsante Riprova) parte anche durante
    /// l'attesa, ma non prima di questa pausa dall'ultimo tentativo finito
    pub(crate) manual_gap: Duration,
}

impl Backoff {
    /// L'attesa dopo `n` tempi scaduti di fila (da 1): `first`, poi il
    /// doppio a ogni volta, fino a `max`.
    pub(crate) fn wait(&self, n: u32) -> Duration {
        self.first
            .saturating_mul(1 << n.saturating_sub(1).min(16))
            .min(self.max)
    }
}

/// 15 s, 30 s, 1, 2, 4 e poi 5 minuti: una stampante bloccata riceve al
/// massimo una dozzina di tentativi all'ora.
pub(crate) const BACKOFF: Backoff = Backoff {
    first: Duration::from_secs(15),
    max: Duration::from_secs(300),
    manual_gap: Duration::from_secs(10),
};

/// Una stampante la cui stampa non risponde.
#[derive(Debug)]
struct Stall {
    /// Tempi scaduti di fila
    timeouts: u32,
    last_attempt: Instant,
    retry_at: Instant,
    /// Lo scanner della stessa stampante rispondeva, l'ultima volta che si è
    /// controllato: la stampante è accesa, è la stampa che non risponde
    scanner_answers: bool,
}

/// Perché una richiesta IPP non è partita.
#[derive(Debug, Clone, Copy, PartialEq)]
pub(crate) struct Waiting {
    pub(crate) retry_in: Duration,
    pub(crate) scanner_answers: bool,
}

impl Stall {
    fn waiting(&self, now: Instant) -> Waiting {
        Waiting {
            retry_in: self.retry_at.saturating_duration_since(now),
            scanner_answers: self.scanner_answers,
        }
    }
}

/// Chi chiede: decide se la richiesta passa durante l'attesa.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum Ask {
    /// Un giro automatico: aspetta la fine dell'attesa.
    Auto,
    /// Il pulsante Riprova: passa, ma non più spesso di `manual_gap`.
    Retry,
    /// Il pulsante Annulla: passa sempre, perché un annullamento perso
    /// lascerebbe uscire la pagina mentre l'app dice "annullata".
    Cancel,
}

/// Le stampanti in attesa, per indirizzo IPP.
#[derive(Debug)]
pub(crate) struct Stalls {
    backoff: Backoff,
    by_printer: Mutex<HashMap<String, Stall>>,
}

impl Stalls {
    pub(crate) fn new(backoff: Backoff) -> Self {
        Stalls {
            backoff,
            by_printer: Mutex::new(HashMap::new()),
        }
    }

    fn lock(&self) -> MutexGuard<'_, HashMap<String, Stall>> {
        self.by_printer.lock().unwrap_or_else(|e| e.into_inner())
    }

    /// Si può mandare una richiesta adesso? Se no, quanto manca. Un tentativo
    /// che parte conta come ultimo tentativo.
    pub(crate) fn begin(&self, printer: &str, ask: Ask) -> Result<(), Waiting> {
        let now = Instant::now();
        let mut map = self.lock();
        let Some(stall) = map.get_mut(printer) else {
            return Ok(());
        };
        let allowed = match ask {
            Ask::Auto => false,
            Ask::Retry => now >= stall.last_attempt + self.backoff.manual_gap,
            Ask::Cancel => true,
        };
        if now < stall.retry_at && !allowed {
            return Err(stall.waiting(now));
        }
        stall.last_attempt = now;
        Ok(())
    }

    /// La richiesta è scaduta senza risposta: la prossima aspetta, il doppio
    /// della volta prima.
    pub(crate) fn timed_out(&self, printer: &str) -> Waiting {
        let now = Instant::now();
        let mut map = self.lock();
        let stall = map.entry(printer.to_owned()).or_insert(Stall {
            timeouts: 0,
            last_attempt: now,
            retry_at: now,
            scanner_answers: false,
        });
        stall.timeouts += 1;
        // Il pulsante Riprova conta la pausa da qui, non dall'inizio del
        // tentativo: con richieste lunghe ripartirebbe subito
        stall.last_attempt = now;
        stall.retry_at = now + self.backoff.wait(stall.timeouts);
        stall.waiting(now)
    }

    /// Com'è andato il controllo dello scanner dopo un tempo scaduto; torna
    /// l'attesa in corso, se c'è.
    pub(crate) fn scanner_checked(&self, printer: &str, answers: bool) -> Option<Waiting> {
        let mut map = self.lock();
        let stall = map.get_mut(printer)?;
        stall.scanner_answers = answers;
        Some(stall.waiting(Instant::now()))
    }

    /// La stampante è in attesa dopo un tempo scaduto (non ha più risposto)?
    pub(crate) fn waiting_for(&self, printer: &str) -> bool {
        self.lock().contains_key(printer)
    }

    /// Una risposta, anche di errore, o una connessione rifiutata: si riparte.
    pub(crate) fn answered(&self, printer: &str) {
        self.lock().remove(printer);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const QUICK: Backoff = Backoff {
        first: Duration::from_millis(40),
        max: Duration::from_millis(100),
        manual_gap: Duration::from_millis(20),
    };

    #[test]
    fn the_wait_doubles_up_to_the_cap_and_an_answer_resets_it() {
        let stalls = Stalls::new(QUICK);
        assert_eq!(stalls.begin("p", Ask::Auto), Ok(()));
        let waits: Vec<_> = (0..4).map(|_| stalls.timed_out("p").retry_in).collect();
        assert_eq!(
            waits,
            [40, 80, 100, 100].map(Duration::from_millis),
            "raddoppia fino al tetto"
        );
        assert!(stalls.begin("p", Ask::Auto).is_err());
        assert_eq!(stalls.begin("altra", Ask::Auto), Ok(()), "solo quella stampante");
        stalls.answered("p");
        assert_eq!(stalls.begin("p", Ask::Auto), Ok(()));
        assert_eq!(stalls.timed_out("p").retry_in, QUICK.first, "si riparte da capo");
    }

    #[test]
    fn after_the_wait_one_attempt_goes_through() {
        let stalls = Stalls::new(QUICK);
        stalls.timed_out("p");
        let waiting = stalls.begin("p", Ask::Auto).unwrap_err();
        assert!(waiting.retry_in <= QUICK.first);
        std::thread::sleep(QUICK.first);
        assert_eq!(stalls.begin("p", Ask::Auto), Ok(()));
    }

    #[test]
    fn a_manual_retry_goes_through_but_not_too_often() {
        let stalls = Stalls::new(QUICK);
        assert_eq!(stalls.begin("p", Ask::Auto), Ok(()));
        stalls.timed_out("p");
        stalls.timed_out("p");
        assert!(stalls.begin("p", Ask::Retry).is_err(), "appena provato");
        std::thread::sleep(QUICK.manual_gap);
        assert_eq!(stalls.begin("p", Ask::Retry), Ok(()));
        assert!(stalls.begin("p", Ask::Retry).is_err(), "il pulsante non fa raffica");
        assert!(stalls.begin("p", Ask::Auto).is_err(), "i giri automatici aspettano");
        assert_eq!(
            stalls.begin("p", Ask::Cancel),
            Ok(()),
            "Annulla passa anche appena provato"
        );
    }

    #[test]
    fn the_scanner_check_is_remembered() {
        let stalls = Stalls::new(QUICK);
        assert_eq!(stalls.scanner_checked("p", true), None, "nessuna attesa");
        assert!(!stalls.timed_out("p").scanner_answers);
        assert!(stalls.scanner_checked("p", true).unwrap().scanner_answers);
        assert!(stalls.begin("p", Ask::Auto).unwrap_err().scanner_answers);
        assert!(stalls.timed_out("p").scanner_answers);
    }
}
