//! Il posto della scansione in corso: una alla volta, ognuna con il suo
//! segnale di annullamento.
//!
//! Il segnale è nuovo per ogni scansione: un annullamento arrivato mentre
//! la scansione si prepara (lettura delle capacità) la ferma appena parte,
//! e non può finire sulla scansione successiva.

use std::sync::{Arc, Mutex};

use crate::escl::CancelToken;

#[derive(Default)]
pub(crate) struct ScanSlot {
    current: Mutex<Option<Arc<CancelToken>>>,
}

impl ScanSlot {
    /// Prende il posto per una scansione nuova; `None` se è occupato.
    pub(crate) fn enter(&self) -> Option<ScanTurn<'_>> {
        self.begin().map(|token| ScanTurn { slot: self, token })
    }

    /// Annulla la scansione in corso, se c'è.
    pub(crate) fn cancel(&self) {
        if let Some(token) = self.lock().as_ref() {
            token.cancel();
        }
    }

    fn begin(&self) -> Option<Arc<CancelToken>> {
        let mut current = self.lock();
        if current.is_some() {
            return None;
        }
        let token = Arc::new(CancelToken::default());
        *current = Some(token.clone());
        Some(token)
    }

    /// Libera il posto, ma solo se è ancora di questa scansione.
    fn end(&self, token: &Arc<CancelToken>) {
        let mut current = self.lock();
        if current.as_ref().is_some_and(|t| Arc::ptr_eq(t, token)) {
            *current = None;
        }
    }

    fn lock(&self) -> std::sync::MutexGuard<'_, Option<Arc<CancelToken>>> {
        // Dentro c'è solo un Option: anche dopo un panic resta coerente
        self.current.lock().unwrap_or_else(|e| e.into_inner())
    }
}

/// Il posto preso: lo libera quando la scansione finisce, comunque finisca.
pub(crate) struct ScanTurn<'a> {
    slot: &'a ScanSlot,
    token: Arc<CancelToken>,
}

impl ScanTurn<'_> {
    pub(crate) fn token(&self) -> &CancelToken {
        &self.token
    }
}

impl Drop for ScanTurn<'_> {
    fn drop(&mut self) {
        self.slot.end(&self.token);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn one_scan_at_a_time() {
        let slot = ScanSlot::default();
        let token = slot.begin().unwrap();
        assert!(slot.begin().is_none());
        slot.end(&token);
        assert!(slot.begin().is_some());
    }

    #[test]
    fn cancel_reaches_only_the_current_scan() {
        let slot = ScanSlot::default();
        // Senza scansione non succede niente, e non resta niente in sospeso
        slot.cancel();
        let first = slot.begin().unwrap();
        assert!(!first.is_cancelled());
        // Annullamento durante la preparazione: resta acceso sul segnale
        slot.cancel();
        assert!(first.is_cancelled());
        slot.end(&first);
        // La scansione dopo parte pulita
        let second = slot.begin().unwrap();
        assert!(!second.is_cancelled());
    }

    #[test]
    fn a_stale_end_does_not_free_someone_elses_slot() {
        let slot = ScanSlot::default();
        let old = slot.begin().unwrap();
        slot.end(&old);
        let new = slot.begin().unwrap();
        slot.end(&old);
        assert!(slot.begin().is_none(), "il posto è ancora della scansione nuova");
        slot.end(&new);
    }

    #[test]
    fn the_turn_frees_the_slot_when_dropped() {
        let slot = ScanSlot::default();
        let turn = slot.enter().unwrap();
        assert!(slot.enter().is_none());
        slot.cancel();
        assert!(turn.token().is_cancelled());
        drop(turn);
        assert!(slot.enter().is_some_and(|t| !t.token().is_cancelled()));
    }
}
