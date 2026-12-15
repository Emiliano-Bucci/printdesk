//! Cosa sta facendo la stampante per questa app: una scansione o una stampa,
//! mai le due insieme. L'interfaccia lo impedisce già; qui lo controlla anche
//! chi riceve i comandi, per quello che sa: un lavoro che nessuno segue più
//! smette di contare dopo [`LEASE`], e uno che la stampante ha in coda senza
//! averlo detto (la risposta all'invio si è persa) conta solo finché lo si
//! cerca. Non è una garanzia: è il meglio che si sa da qui.
//!
//! La scansione occupa il posto dall'inizio alla fine, con un segnale di
//! annullamento nuovo ogni volta: un annullamento arrivato mentre si prepara
//! (lettura delle capacità) la ferma appena parte, e non può finire sulla
//! scansione successiva.
//!
//! La stampa è in corso mentre si manda una pagina e finché un lavoro
//! mandato non è finito. Un lavoro aperto conta solo se qualcuno lo segue
//! (l'interfaccia ne chiede lo stato ogni 2 s): se nessuno lo chiede più per
//! [`LEASE`], l'interfaccia l'ha lasciato (ricaricata, chiusa) e la scansione
//! non resta bloccata per sempre. Lo stesso per una pagina mandata senza
//! risposta ("invio incerto"): conta finché l'interfaccia la cerca
//! (`AppState::find`), e se la trova diventa un lavoro aperto.
//!
//! Mentre qualcuno segue il lavoro la scansione aspetta la "stampa in
//! corso"; se nessuno lo segue più da [`FOLLOWED`] (la stampa si è fermata
//! per un errore, l'interfaccia è stata ricaricata) la stampante "sta ancora
//! finendo", e lo dice un messaggio diverso.
//!
//! Una stampa in pausa non blocca la scansione: l'interfaccia annulla il
//! lavoro aperto quando si ferma, e la stampante resta libera. Per riprendere
//! serve un nuovo `print_page`, che una scansione in corso rifiuta.

use std::collections::HashMap;
use std::sync::{Arc, Mutex, MutexGuard};
use std::time::{Duration, Instant};

use crate::escl::CancelToken;

/// Dopo quanto un lavoro che nessuno segue più smette di bloccare la
/// scansione. Ben sopra un giro di lettura dello stato (2 s più la coda e,
/// al peggio, il tempo massimo di una richiesta).
pub(crate) const LEASE: Duration = Duration::from_secs(30);

/// Seguito più di recente di così, un lavoro è una stampa in corso; se no la
/// stampante sta solo finendo (vedi [`Conflict::Finishing`]). Qualche giro di
/// lettura dello stato, che arriva ogni 2 s.
pub(crate) const FOLLOWED: Duration = Duration::from_secs(10);

/// Un lavoro di stampa: (indirizzo della stampante, job-id), come in `AppState::jobs`.
pub(crate) type JobKey = (String, i32);

/// Una pagina mandata: (indirizzo della stampante, nome del lavoro), come in `AppState::sent`.
pub(crate) type SentName = (String, String);

/// Quello che tiene la stampa in corso dopo l'invio.
#[derive(Debug, Clone, PartialEq, Eq, Hash)]
enum Pending {
    /// Un lavoro con il suo numero
    Job(JobKey),
    /// Una pagina mandata senza risposta: forse la stampante l'ha in coda
    Unsure(SentName),
}

/// Il comando non parte perché la stampante sta facendo l'altra cosa.
#[derive(Debug, PartialEq, thiserror::Error)]
pub(crate) enum Conflict {
    #[error("c'è una scansione in corso: la stampa può partire quando è finita")]
    Scanning,
    #[error("c'è una stampa in corso: la scansione può partire quando è finita")]
    Printing,
    #[error("la stampante sta ancora finendo l'ultima pagina: la scansione può partire tra poco")]
    Finishing,
}

impl Conflict {
    pub(crate) fn kind(&self) -> &'static str {
        match self {
            Conflict::Scanning => "scanning",
            Conflict::Printing => "printing",
            Conflict::Finishing => "finishing",
        }
    }
}

#[derive(Default)]
pub(crate) struct Activity {
    state: Mutex<State>,
}

#[derive(Default)]
struct State {
    scan: Option<Arc<CancelToken>>,
    /// Pagine in viaggio verso la stampante
    sending: usize,
    /// Lavori mandati e non ancora finiti, e pagine senza risposta, con
    /// l'ultima volta che qualcuno li ha seguiti
    open: HashMap<Pending, Instant>,
}

impl State {
    /// Che cosa tiene ferma la scansione; dimentica quello che nessuno segue da [`LEASE`].
    fn printing(&mut self, now: Instant) -> Option<Conflict> {
        let age = |seen: &Instant| now.saturating_duration_since(*seen);
        self.open.retain(|_, seen| age(seen) < LEASE);
        if self.sending > 0 || self.open.values().any(|seen| age(seen) < FOLLOWED) {
            Some(Conflict::Printing)
        } else if !self.open.is_empty() {
            Some(Conflict::Finishing)
        } else {
            None
        }
    }

    /// Rinnova, ma solo se c'è ancora: quello che è finito nel frattempo resta finito.
    fn renew(&mut self, pending: &Pending, now: Instant) {
        if let Some(seen) = self.open.get_mut(pending) {
            *seen = now;
        }
    }
}

impl Activity {
    /// Prende il posto per una scansione nuova.
    pub(crate) fn enter_scan(&self) -> Result<ScanTurn<'_>, Conflict> {
        self.begin_scan(Instant::now())
            .map(|token| ScanTurn { activity: self, token })
    }

    /// C'è una scansione in corso (le letture del risparmio energetico aspettano).
    pub(crate) fn scanning(&self) -> bool {
        self.lock().scan.is_some()
    }

    /// Annulla la scansione in corso, se c'è.
    pub(crate) fn cancel_scan(&self) {
        if let Some(token) = self.lock().scan.as_ref() {
            token.cancel();
        }
    }

    /// Una pagina sta per partire: tiene la stampa in corso finché il turno vive.
    pub(crate) fn enter_print(&self) -> Result<PrintTurn<'_>, Conflict> {
        let mut state = self.lock();
        if state.scan.is_some() {
            return Err(Conflict::Scanning);
        }
        state.sending += 1;
        Ok(PrintTurn { activity: self })
    }

    /// Un lavoro mandato, o seguito ancora: la stampa è in corso.
    pub(crate) fn job_seen(&self, job: JobKey) {
        self.job_seen_at(job, Instant::now());
    }

    /// Il lavoro si segue ancora, se non è finito nel frattempo (un
    /// annullamento arrivato durante la lettura dello stato vince).
    pub(crate) fn job_renew(&self, job: JobKey) {
        self.lock().renew(&Pending::Job(job), Instant::now());
    }

    /// Il lavoro è finito o annullato.
    pub(crate) fn job_done(&self, job: JobKey) {
        self.lock().open.remove(&Pending::Job(job));
    }

    /// La pagina è partita ma la risposta no: forse la stampante l'ha in coda.
    pub(crate) fn unsure_sent(&self, name: SentName) {
        self.lock().open.insert(Pending::Unsure(name), Instant::now());
    }

    /// La pagina senza risposta si cerca ancora.
    pub(crate) fn unsure_renew(&self, name: SentName) {
        self.lock().renew(&Pending::Unsure(name), Instant::now());
    }

    /// La ricerca della pagina senza risposta riprende fra `retry_in` (la
    /// stampa è in attesa dopo un tempo scaduto, vedi `stall`): chi la cerca
    /// la segue fino ad allora, e da lì contano FOLLOWED e LEASE.
    pub(crate) fn unsure_hold(&self, name: SentName, retry_in: Duration) {
        self.lock().renew(&Pending::Unsure(name), Instant::now() + retry_in);
    }

    /// La pagina senza risposta è stata trovata (ora è un lavoro aperto).
    pub(crate) fn unsure_done(&self, name: SentName) {
        self.lock().open.remove(&Pending::Unsure(name));
    }

    fn job_seen_at(&self, job: JobKey, now: Instant) {
        self.lock().open.insert(Pending::Job(job), now);
    }

    fn begin_scan(&self, now: Instant) -> Result<Arc<CancelToken>, Conflict> {
        let mut state = self.lock();
        if state.scan.is_some() {
            return Err(Conflict::Scanning);
        }
        if let Some(conflict) = state.printing(now) {
            return Err(conflict);
        }
        let token = Arc::new(CancelToken::default());
        state.scan = Some(token.clone());
        Ok(token)
    }

    /// Libera il posto, ma solo se è ancora di questa scansione.
    fn end_scan(&self, token: &Arc<CancelToken>) {
        let mut state = self.lock();
        if state.scan.as_ref().is_some_and(|t| Arc::ptr_eq(t, token)) {
            state.scan = None;
        }
    }

    fn lock(&self) -> MutexGuard<'_, State> {
        // Dentro ci sono solo contatori e un elenco: anche dopo un panic restano coerenti
        self.state.lock().unwrap_or_else(|e| e.into_inner())
    }
}

#[cfg(test)]
impl Activity {
    /// Le pagine in viaggio.
    pub(crate) fn sending(&self) -> usize {
        self.lock().sending
    }

    /// Come se tutto fosse stato seguito l'ultima volta `ago` fa.
    pub(crate) fn age(&self, ago: Duration) {
        for seen in self.lock().open.values_mut() {
            *seen -= ago;
        }
    }
}

/// Il posto della scansione: lo libera quando la scansione finisce, comunque finisca.
pub(crate) struct ScanTurn<'a> {
    activity: &'a Activity,
    token: Arc<CancelToken>,
}

impl ScanTurn<'_> {
    pub(crate) fn token(&self) -> &CancelToken {
        &self.token
    }
}

impl Drop for ScanTurn<'_> {
    fn drop(&mut self) {
        self.activity.end_scan(&self.token);
    }
}

/// Una pagina in viaggio: quando la risposta arriva (o non arriva) smette di contare.
pub(crate) struct PrintTurn<'a> {
    activity: &'a Activity,
}

impl Drop for PrintTurn<'_> {
    fn drop(&mut self) {
        self.activity.lock().sending -= 1;
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn job(id: i32) -> JobKey {
        ("http://192.168.1.20:631/ipp/print".into(), id)
    }

    #[test]
    fn one_scan_at_a_time() {
        let activity = Activity::default();
        let token = activity.begin_scan(Instant::now()).unwrap();
        assert_eq!(activity.begin_scan(Instant::now()).err(), Some(Conflict::Scanning));
        activity.end_scan(&token);
        assert!(activity.begin_scan(Instant::now()).is_ok());
    }

    #[test]
    fn cancel_reaches_only_the_current_scan() {
        let activity = Activity::default();
        // Senza scansione non succede niente, e non resta niente in sospeso
        activity.cancel_scan();
        let first = activity.begin_scan(Instant::now()).unwrap();
        assert!(!first.is_cancelled());
        // Annullamento durante la preparazione: resta acceso sul segnale
        activity.cancel_scan();
        assert!(first.is_cancelled());
        activity.end_scan(&first);
        // La scansione dopo parte pulita
        let second = activity.begin_scan(Instant::now()).unwrap();
        assert!(!second.is_cancelled());
    }

    #[test]
    fn a_stale_end_does_not_free_someone_elses_slot() {
        let activity = Activity::default();
        let old = activity.begin_scan(Instant::now()).unwrap();
        activity.end_scan(&old);
        let new = activity.begin_scan(Instant::now()).unwrap();
        activity.end_scan(&old);
        assert!(
            activity.begin_scan(Instant::now()).is_err(),
            "il posto è ancora della scansione nuova"
        );
        activity.end_scan(&new);
    }

    #[test]
    fn the_turn_frees_the_slot_when_dropped() {
        let activity = Activity::default();
        let turn = activity.enter_scan().unwrap();
        assert!(activity.enter_scan().is_err());
        activity.cancel_scan();
        assert!(turn.token().is_cancelled());
        drop(turn);
        assert!(activity.enter_scan().is_ok_and(|t| !t.token().is_cancelled()));
    }

    #[test]
    fn a_page_on_its_way_blocks_scanning_and_a_scan_blocks_printing() {
        let activity = Activity::default();
        let page = activity.enter_print().unwrap();
        let other = activity.enter_print().unwrap();
        assert_eq!(activity.enter_scan().err(), Some(Conflict::Printing));
        drop(page);
        assert_eq!(
            activity.enter_scan().err(),
            Some(Conflict::Printing),
            "c'è ancora una pagina"
        );
        drop(other);

        let scan = activity.enter_scan().unwrap();
        assert_eq!(activity.enter_print().err(), Some(Conflict::Scanning));
        drop(scan);
        assert!(activity.enter_print().is_ok());
    }

    #[test]
    fn an_open_job_blocks_scanning_until_it_is_done() {
        let activity = Activity::default();
        activity.job_seen(job(7));
        activity.job_seen(job(8));
        assert_eq!(activity.enter_scan().err(), Some(Conflict::Printing));
        activity.job_done(job(7));
        assert!(activity.enter_scan().is_err(), "il lavoro 8 è ancora aperto");
        activity.job_done(job(8));
        assert!(activity.enter_scan().is_ok());
    }

    #[test]
    fn a_job_nobody_follows_stops_blocking_after_the_lease() {
        let activity = Activity::default();
        let start = Instant::now();
        activity.job_seen_at(job(7), start);
        assert!(activity.begin_scan(start + LEASE - Duration::from_secs(1)).is_err());
        // Seguito di nuovo: il conto riparte
        activity.job_seen_at(job(7), start + LEASE - Duration::from_secs(1));
        assert!(activity.begin_scan(start + LEASE).is_err());
        let token = activity.begin_scan(start + LEASE * 2).unwrap();
        activity.end_scan(&token);
        assert!(
            activity.lock().open.is_empty(),
            "il lavoro lasciato non resta in memoria"
        );
    }

    /// Seguito da poco: stampa in corso. Lasciato: la stampante sta finendo.
    #[test]
    fn a_job_nobody_follows_is_only_finishing() {
        let activity = Activity::default();
        let start = Instant::now();
        activity.job_seen_at(job(7), start);
        assert_eq!(activity.begin_scan(start).err(), Some(Conflict::Printing));
        assert_eq!(activity.begin_scan(start + FOLLOWED).err(), Some(Conflict::Finishing));
        // Una pagina in viaggio è sempre una stampa in corso
        let page = activity.enter_print().unwrap();
        assert_eq!(activity.begin_scan(start + FOLLOWED).err(), Some(Conflict::Printing));
        drop(page);
    }

    /// Una pagina senza risposta blocca come un lavoro finché la si cerca;
    /// trovata, diventa il suo lavoro; un rinnovo non la fa rinascere.
    #[test]
    fn an_unsure_page_blocks_while_it_is_looked_for() {
        let name = || {
            (
                "http://192.168.1.20:631/ipp/print".to_string(),
                "PrintDesk 1".to_string(),
            )
        };
        let activity = Activity::default();
        activity.unsure_sent(name());
        assert_eq!(activity.enter_scan().err(), Some(Conflict::Printing));
        activity.age(FOLLOWED);
        assert_eq!(activity.enter_scan().err(), Some(Conflict::Finishing));
        activity.unsure_renew(name());
        assert_eq!(activity.enter_scan().err(), Some(Conflict::Printing));
        activity.age(LEASE);
        assert!(activity.enter_scan().is_ok(), "nessuno la cerca più");

        activity.unsure_sent(name());
        activity.job_seen(job(9));
        activity.unsure_done(name());
        activity.unsure_renew(name());
        activity.job_done(job(9));
        assert!(activity.enter_scan().is_ok());
    }

    /// Un rinnovo dopo la fine (la lettura dello stato e l'annullamento si
    /// incrociano) non riapre il lavoro.
    #[test]
    fn a_renew_does_not_reopen_a_finished_job() {
        let activity = Activity::default();
        activity.job_renew(job(7));
        assert!(activity.enter_scan().is_ok());
        activity.job_seen(job(7));
        activity.job_done(job(7));
        activity.job_renew(job(7));
        assert!(activity.enter_scan().is_ok());
    }
}
