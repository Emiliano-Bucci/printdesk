//! Una richiesta alla stampante alla volta, per IPP ed eSCL insieme: il suo
//! server web ha pochi posti per le connessioni.

/// Il turno per parlare con la stampante, con il client HTTP condiviso.
/// La stessa regola vale per stato, stampa e scansione, quindi tutti usano
/// lo stesso turno.
// Al merge con la tappa 2 l'implementazione diventa `queue::PrinterQueue`,
// che fa la stessa cosa: basta `impl Turns for PrinterQueue` che chiama `run`.
pub(crate) trait Turns {
    async fn turn<T>(&self, request: impl AsyncFnOnce(&reqwest::Client) -> T) -> T;
}

pub(crate) struct PrinterTurns {
    http: reqwest::Client,
    turn: tokio::sync::Mutex<()>,
}

impl PrinterTurns {
    pub(crate) fn new(http: reqwest::Client) -> Self {
        PrinterTurns {
            http,
            turn: tokio::sync::Mutex::new(()),
        }
    }
}

impl Turns for PrinterTurns {
    async fn turn<T>(&self, request: impl AsyncFnOnce(&reqwest::Client) -> T) -> T {
        let _turn = self.turn.lock().await;
        request(&self.http).await
    }
}
