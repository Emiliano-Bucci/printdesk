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
//! La manutenzione (pulizia delle testine, allineamento, pagine interne,
//! vedi `maintenance`) esclude stampa e scansione, e loro escludono lei:
//! occupa il posto dalla richiesta fino al tempo che la stampante ci mette,
//! stimato per ogni comando, perché la stampante non dice quando ha finito.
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
    #[error("la stampante sta facendo la manutenzione: può ripartire quando ha finito")]
    Maintenance,
}

impl Conflict {
    pub(crate) fn kind(&self) -> &'static str {
        match self {
            Conflict::Scanning => "scanning",
            Conflict::Printing => "printing",
            Conflict::Finishing => "finishing",
            Conflict::Maintenance => "maintenance",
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
    /// La manutenzione occupa la stampante fino a qui; il numero dice di
    /// quale turno è il posto (vedi [`MaintenanceTurn`])
    maintenance: Option<(Instant, u64)>,
    /// Il numero dell'ultimo turno di manutenzione dato
    maintenance_turns: u64,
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

    /// La manutenzione è in corso? Dimentica quella finita.
    fn maintaining(&mut self, now: Instant) -> bool {
        self.maintenance = self.maintenance.filter(|(until, _)| now < *until);
        self.maintenance.is_some()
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

    /// C'è una manutenzione in corso (le letture di LEDM aspettano).
    pub(crate) fn maintaining(&self) -> bool {
        self.lock().maintaining(Instant::now())
    }

    /// C'è una stampa in corso, o la stampante sta finendo l'ultima pagina
    /// (le letture dei dettagli aspettano).
    pub(crate) fn printing(&self) -> bool {
        self.lock().printing(Instant::now()).is_some()
    }

    /// Prende la stampante per un comando di manutenzione: mai durante una
    /// stampa, una scansione o un'altra manutenzione. Il turno la tiene
    /// finché vive; [`MaintenanceTurn::keep`] la tiene anche dopo.
    pub(crate) fn enter_maintenance(&self) -> Result<MaintenanceTurn<'_>, Conflict> {
        let turn = self.begin_maintenance(Instant::now())?;
        Ok(MaintenanceTurn { activity: self, turn })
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
        if state.maintaining(Instant::now()) {
            return Err(Conflict::Maintenance);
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
        if state.maintaining(now) {
            return Err(Conflict::Maintenance);
        }
        if let Some(conflict) = state.printing(now) {
            return Err(conflict);
        }
        let token = Arc::new(CancelToken::default());
        state.scan = Some(token.clone());
        Ok(token)
    }

    fn begin_maintenance(&self, now: Instant) -> Result<u64, Conflict> {
        let mut state = self.lock();
        if state.scan.is_some() {
            return Err(Conflict::Scanning);
        }
        if state.maintaining(now) {
            return Err(Conflict::Maintenance);
        }
        if let Some(conflict) = state.printing(now) {
            return Err(conflict);
        }
        // Fino a `keep` o alla fine del turno: il tetto vale se il turno si perde
        state.maintenance_turns += 1;
        state.maintenance = Some((now + MAINTENANCE_TURN, state.maintenance_turns));
        Ok(state.maintenance_turns)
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

    /// Come se tutto fosse stato seguito l'ultima volta `ago` fa, e la
    /// manutenzione fosse partita `ago` prima.
    pub(crate) fn age(&self, ago: Duration) {
        let mut state = self.lock();
        for seen in state.open.values_mut() {
            *seen -= ago;
        }
        if let Some((until, _)) = state.maintenance.as_mut() {
            *until -= ago;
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

/// Un comando di manutenzione: tiene la stampante finché vive. Tocca il
/// posto solo se è ancora suo: passato il tetto, può averlo preso un altro.
pub(crate) struct MaintenanceTurn<'a> {
    activity: &'a Activity,
    turn: u64,
}

impl MaintenanceTurn<'_> {
    /// La stampante ha accettato (o forse sì): resta occupata per `busy`.
    pub(crate) fn keep(self, busy: Duration) {
        let mut state = self.activity.lock();
        if let Some(place) = state.maintenance.as_mut().filter(|(_, turn)| *turn == self.turn) {
            place.0 = Instant::now() + busy;
        }
        drop(state);
        std::mem::forget(self);
    }
}

impl Drop for MaintenanceTurn<'_> {
    fn drop(&mut self) {
        let mut state = self.activity.lock();
        if state.maintenance.is_some_and(|(_, turn)| turn == self.turn) {
            state.maintenance = None;
        }
    }
}

/// Il tetto di un turno di manutenzione che nessuno chiude: ben sopra il
/// tempo massimo di una richiesta.
const MAINTENANCE_TURN: Duration = Duration::from_secs(5 * 60);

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

    /// La manutenzione esclude stampa e scansione, e loro escludono lei.
    #[test]
    fn maintenance_excludes_printing_and_scanning() {
        let activity = Activity::default();
        let scan = activity.enter_scan().unwrap();
        assert_eq!(activity.enter_maintenance().err(), Some(Conflict::Scanning));
        drop(scan);
        let page = activity.enter_print().unwrap();
        assert_eq!(activity.enter_maintenance().err(), Some(Conflict::Printing));
        drop(page);
        activity.job_seen(job(3));
        assert_eq!(activity.enter_maintenance().err(), Some(Conflict::Printing));
        activity.job_done(job(3));

        let turn = activity.enter_maintenance().unwrap();
        assert!(activity.maintaining());
        assert_eq!(activity.enter_maintenance().err(), Some(Conflict::Maintenance));
        assert_eq!(activity.enter_scan().err(), Some(Conflict::Maintenance));
        assert_eq!(activity.enter_print().err(), Some(Conflict::Maintenance));
        drop(turn);
        assert!(!activity.maintaining(), "rifiutata: la stampante è libera");
        assert!(activity.enter_scan().is_ok());
    }

    /// Accettato il comando, la stampante resta occupata per il tempo stimato.
    #[test]
    fn an_accepted_maintenance_holds_the_printer_for_its_time() {
        let activity = Activity::default();
        activity.enter_maintenance().unwrap().keep(Duration::from_secs(60));
        assert_eq!(activity.enter_print().err(), Some(Conflict::Maintenance));
        activity.age(Duration::from_secs(59));
        assert!(activity.maintaining());
        activity.age(Duration::from_secs(1));
        assert!(!activity.maintaining());
        assert!(activity.enter_print().is_ok());
    }

    /// Un turno rimasto appeso oltre il tetto non tocca il posto di quello dopo.
    #[test]
    fn an_old_maintenance_turn_leaves_the_next_one_alone() {
        let activity = Activity::default();
        let old = activity.enter_maintenance().unwrap();
        activity.age(MAINTENANCE_TURN);
        let new = activity.enter_maintenance().unwrap();
        drop(old);
        assert!(activity.maintaining(), "il posto è del turno nuovo");
        activity.age(MAINTENANCE_TURN);
        let late = activity.enter_maintenance().unwrap();
        new.keep(Duration::from_secs(60));
        assert!(activity.maintaining());
        drop(late);
        assert!(!activity.maintaining(), "keep del turno vecchio non l'ha allungato");
    }

    /// La stampa in corso, e quella che sta finendo, contano per `printing`.
    #[test]
    fn printing_counts_sending_and_open_jobs() {
        let activity = Activity::default();
        assert!(!activity.printing());
        let page = activity.enter_print().unwrap();
        assert!(activity.printing());
        drop(page);
        activity.job_seen(job(4));
        assert!(activity.printing());
        activity.age(FOLLOWED);
        assert!(activity.printing(), "sta finendo");
        activity.age(LEASE);
        assert!(!activity.printing(), "nessuno lo segue più");
    }
}
