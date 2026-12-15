//! Coda delle richieste a un dispositivo.
//!
//! La OfficeJet ha pochi posti per le connessioni: se lo stato, l'invio di una
//! pagina e la lettura di un lavoro arrivano insieme, qualcuno resta appeso
//! fino a scadere. Qui ogni richiesta aspetta il suo turno, nell'ordine di
//! arrivo (il Mutex di tokio è equo), e ne parte una sola alla volta.
//!
//! La coda non sa niente di IPP: custodisce una risorsa qualsiasi (qui il
//! client HTTP) e la presta a una richiesta per volta. Stampa (IPP) e
//! scansione (eSCL) parlano con la stessa macchina, quindi usano la stessa
//! coda, [`PrinterQueue`]: il turno vale per una richiesta, così lo stato si
//! legge anche fra una pagina e l'altra di una scansione.

use tokio::sync::Mutex;

pub(crate) struct DeviceQueue<R> {
    resource: R,
    turn: Mutex<()>,
}

impl<R> DeviceQueue<R> {
    pub(crate) fn new(resource: R) -> Self {
        DeviceQueue {
            resource,
            turn: Mutex::new(()),
        }
    }

    /// Esegue `request` quando è il suo turno, prestandole la risorsa.
    pub(crate) async fn run<T>(&self, request: impl AsyncFnOnce(&R) -> T) -> T {
        let _turn = self.turn.lock().await;
        request(&self.resource).await
    }
}

/// La coda della stampante, con il client HTTP condiviso da IPP ed eSCL.
pub(crate) type PrinterQueue = DeviceQueue<reqwest::Client>;

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::Arc;
    use std::sync::atomic::{AtomicBool, AtomicUsize, Ordering};
    use std::time::Duration;

    #[tokio::test]
    async fn one_request_at_a_time_in_arrival_order() {
        let queue = Arc::new(DeviceQueue::new(()));
        let busy = Arc::new(AtomicBool::new(false));
        let order = Arc::new(std::sync::Mutex::new(Vec::new()));
        let overlaps = Arc::new(AtomicUsize::new(0));

        let mut tasks = Vec::new();
        for i in 0..5 {
            let (queue, busy, order, overlaps) =
                (queue.clone(), busy.clone(), order.clone(), overlaps.clone());
            tasks.push(tokio::spawn(async move {
                queue
                    .run(async |_| {
                        if busy.swap(true, Ordering::SeqCst) {
                            overlaps.fetch_add(1, Ordering::SeqCst);
                        }
                        order.lock().unwrap().push(i);
                        tokio::time::sleep(Duration::from_millis(15)).await;
                        busy.store(false, Ordering::SeqCst);
                    })
                    .await
            }));
            // Arrivano una dopo l'altra
            tokio::time::sleep(Duration::from_millis(2)).await;
        }
        for t in tasks {
            t.await.unwrap();
        }
        assert_eq!(overlaps.load(Ordering::SeqCst), 0);
        assert_eq!(*order.lock().unwrap(), vec![0, 1, 2, 3, 4]);
    }

    /// Una richiesta interrotta (per esempio scaduta) lascia libero il turno.
    #[tokio::test]
    async fn an_abandoned_request_frees_the_turn() {
        let queue = DeviceQueue::new(());
        let stuck = tokio::time::timeout(
            Duration::from_millis(10),
            queue.run(async |_| std::future::pending::<()>().await),
        );
        assert!(stuck.await.is_err());
        let next = tokio::time::timeout(Duration::from_millis(100), queue.run(async |_| 7));
        assert_eq!(next.await.ok(), Some(7));
    }
}
