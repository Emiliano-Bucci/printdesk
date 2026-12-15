//! Perché una scansione si ferma prima della fine, già tradotto: l'unica
//! tabella dai codici di eSCL/PWG (`AdfState`, `JobStateReason`) al testo.
//! All'interfaccia arriva solo il testo, mai il codice.

use std::fmt;

use serde::{Serialize, Serializer};

/// Un problema dell'alimentatore.
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) enum FeederProblem {
    Jam,
    Mispick,
    Multipick,
    HatchOpen,
    TrayOverloaded,
    TrayFailed,
    PageTooShort,
    PageTooLong,
    /// Un codice che la tabella non conosce: resta solo per `Debug`
    Unknown(String),
}

impl FeederProblem {
    fn text(&self) -> &'static str {
        match self {
            FeederProblem::Jam => "un foglio si è inceppato nell'alimentatore",
            FeederProblem::Mispick => "l'alimentatore non è riuscito a prendere un foglio",
            FeederProblem::Multipick => "l'alimentatore ha preso più fogli insieme",
            FeederProblem::HatchOpen => "lo sportello dell'alimentatore è aperto",
            FeederProblem::TrayOverloaded => "ci sono troppi fogli nell'alimentatore",
            FeederProblem::TrayFailed => "l'alimentatore ha un guasto",
            FeederProblem::PageTooShort => "un foglio è troppo corto per l'alimentatore",
            FeederProblem::PageTooLong => "un foglio è troppo lungo per l'alimentatore",
            FeederProblem::Unknown(_) => "problema con l'alimentatore",
        }
    }
}

impl fmt::Display for FeederProblem {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str(self.text())
    }
}

/// Perché una scansione è incompleta: le pagine arrivate si salvano, e
/// l'interfaccia scrive "Scansione incompleta: {motivo}".
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) enum StopReason {
    Feeder(FeederProblem),
    /// Annullata dal pannello della stampante
    CancelledAtDevice,
    /// Raggiunto il tetto di spazio della scansione
    Limit,
}

impl StopReason {
    fn text(&self) -> &'static str {
        match self {
            StopReason::Feeder(problem) => problem.text(),
            StopReason::CancelledAtDevice => "annullata dal pannello della stampante",
            StopReason::Limit => "raggiunto il limite di 2 GB per scansione",
        }
    }

    /// La tabella: un codice di `AdfState` (con o senza "ScannerAdf") o di
    /// `JobStateReason`, in CamelCase come in eSCL o con i trattini come in
    /// IPP. `None` per i codici che non dicono perché ci si è fermati.
    pub(super) fn from_code(code: &str) -> Option<Self> {
        let key = code
            .chars()
            .filter(char::is_ascii_alphanumeric)
            .collect::<String>()
            .to_ascii_lowercase();
        let key = key.strip_prefix("scanneradf").unwrap_or(&key);
        let problem = match key {
            "jam" | "mediajam" | "documentjam" => FeederProblem::Jam,
            "mispick" | "mediamisfeed" => FeederProblem::Mispick,
            "multipickdetected" | "multipick" | "multifeed" => FeederProblem::Multipick,
            "hatchopen" | "coveropen" | "dooropen" | "interlockopen" => FeederProblem::HatchOpen,
            "inputtrayoverloaded" => FeederProblem::TrayOverloaded,
            "inputtrayfailed" | "inputtraymissing" => FeederProblem::TrayFailed,
            "duplexpagetooshort" => FeederProblem::PageTooShort,
            "duplexpagetoolong" => FeederProblem::PageTooLong,
            "jobcanceledbyuser" | "jobcanceledatdevice" | "jobcanceledbyoperator" => {
                return Some(StopReason::CancelledAtDevice);
            }
            _ => return None,
        };
        Some(StopReason::Feeder(problem))
    }
}

impl fmt::Display for StopReason {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str(self.text())
    }
}

impl Serialize for StopReason {
    fn serialize<S: Serializer>(&self, serializer: S) -> Result<S::Ok, S::Error> {
        serializer.serialize_str(self.text())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn codes_in_one_table() {
        let feeder = |p| Some(StopReason::Feeder(p));
        for (code, expected) in [
            ("ScannerAdfJam", feeder(FeederProblem::Jam)),
            ("MediaJam", feeder(FeederProblem::Jam)),
            ("ScannerAdfMispick", feeder(FeederProblem::Mispick)),
            ("ScannerAdfMultipickDetected", feeder(FeederProblem::Multipick)),
            ("ScannerAdfHatchOpen", feeder(FeederProblem::HatchOpen)),
            ("cover-open", feeder(FeederProblem::HatchOpen)),
            ("ScannerAdfInputTrayOverloaded", feeder(FeederProblem::TrayOverloaded)),
            ("ScannerAdfDuplexPageTooLong", feeder(FeederProblem::PageTooLong)),
            ("JobCanceledByUser", Some(StopReason::CancelledAtDevice)),
            ("JobCanceledAtDevice", Some(StopReason::CancelledAtDevice)),
            ("job-canceled-at-device", Some(StopReason::CancelledAtDevice)),
            ("JobCompletedSuccessfully", None),
            ("AbortedBySystem", None),
        ] {
            assert_eq!(StopReason::from_code(code), expected, "{code}");
        }
    }

    /// Il codice grezzo non arriva mai all'utente.
    #[test]
    fn raw_codes_never_in_display() {
        let unknown = FeederProblem::Unknown("ScannerAdfWeirdThing".into());
        assert_eq!(unknown.to_string(), "problema con l'alimentatore");
        assert!(format!("{unknown:?}").contains("WeirdThing"));
        let reason = StopReason::Feeder(unknown);
        assert_eq!(serde_json::to_value(&reason).unwrap(), "problema con l'alimentatore");
        assert_eq!(
            StopReason::Limit.to_string(),
            "raggiunto il limite di 2 GB per scansione"
        );
    }
}
