//! Stato dello scanner (`ScannerStatus`): stato generale, alimentatore e
//! lavori recenti.

use serde::{Serialize, Serializer};

use super::EsclError;
use super::stop::{FeederProblem, StopReason};
use crate::xml;

/// All'interfaccia vanno solo `state` e `adf`; i lavori servono a capire
/// come è finita una scansione dall'alimentatore.
#[derive(Debug, Clone, PartialEq, Serialize)]
pub(crate) struct ScannerStatus {
    /// "Idle", "Processing", "Testing", "Stopped", "Down"
    pub(super) state: String,
    pub(super) adf: Option<AdfState>,
    #[serde(skip_serializing)]
    pub(super) jobs: Vec<JobInfo>,
}

impl ScannerStatus {
    /// Il lavoro con quel percorso ("/eSCL/ScanJobs/id") o quell'UUID.
    pub(super) fn job(&self, path: &str, uuid: &str) -> Option<&JobInfo> {
        self.jobs.iter().find(|j| {
            j.uuid.as_deref() == Some(uuid)
                || j.uri
                    .as_deref()
                    .is_some_and(|u| u.trim_end_matches('/').ends_with(path))
        })
    }
}

#[derive(Debug, Clone, PartialEq)]
pub(super) struct JobInfo {
    uri: Option<String>,
    uuid: Option<String>,
    /// "Pending", "Processing", "Completed", "Canceled", "Aborted"
    state: Option<String>,
    reasons: Vec<String>,
}

impl JobInfo {
    /// Finito prima del tempo: annullato o interrotto da un problema.
    pub(super) fn interrupted(&self) -> bool {
        matches!(self.state.as_deref(), Some("Aborted" | "Canceled"))
    }

    /// Perché il lavoro si è interrotto. L'annullamento dal pannello vince:
    /// è la scelta di chi sta alla stampante. Poi conta lo stato
    /// dell'alimentatore, poi i motivi del lavoro; un lavoro `Canceled`
    /// senza motivo noto è stato annullato alla stampante (i nostri
    /// annullamenti non arrivano qui).
    pub(super) fn stop_reason(&self, adf: Option<&AdfState>) -> StopReason {
        let from_job = self.reasons.iter().find_map(|r| StopReason::from_code(r));
        if from_job == Some(StopReason::CancelledAtDevice) {
            return StopReason::CancelledAtDevice;
        }
        adf.and_then(AdfState::feeder_problem)
            .map(StopReason::Feeder)
            .or(from_job)
            .unwrap_or_else(|| {
                if self.state.as_deref() == Some("Canceled") {
                    StopReason::CancelledAtDevice
                } else {
                    // Il codice grezzo resta solo per `Debug`
                    StopReason::Feeder(FeederProblem::Unknown(self.reasons.join(", ")))
                }
            })
    }
}

/// `AdfState` di eSCL, già tradotto: questa è l'unica tabella, l'interfaccia
/// riceve solo il tipo ("loaded", "jam", "hatch-open"…).
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) enum AdfState {
    Loaded,
    Empty,
    Processing,
    Jam,
    Mispick,
    Multipick,
    HatchOpen,
    /// Tutti gli altri ("InputTrayFailed", "DuplexPageTooLong"…), senza il
    /// prefisso "ScannerAdf"
    Other(String),
}

impl AdfState {
    fn parse(raw: &str) -> Self {
        let name = raw.strip_prefix("ScannerAdf").unwrap_or(raw);
        match name {
            "Loaded" => AdfState::Loaded,
            "Empty" => AdfState::Empty,
            "Processing" => AdfState::Processing,
            "Jam" => AdfState::Jam,
            "Mispick" => AdfState::Mispick,
            "MultipickDetected" => AdfState::Multipick,
            "HatchOpen" => AdfState::HatchOpen,
            other => AdfState::Other(other.to_string()),
        }
    }

    fn kind(&self) -> &'static str {
        match self {
            AdfState::Loaded => "loaded",
            AdfState::Empty => "empty",
            AdfState::Processing => "processing",
            AdfState::Jam => "jam",
            AdfState::Mispick => "mispick",
            AdfState::Multipick => "multipick",
            AdfState::HatchOpen => "hatch-open",
            AdfState::Other(_) => "other",
        }
    }

    /// Un guasto dell'alimentatore, se c'è. Vuoto non è un guasto: a fine
    /// scansione è lo stato normale.
    pub(super) fn feeder_problem(&self) -> Option<FeederProblem> {
        match self {
            AdfState::Loaded | AdfState::Processing | AdfState::Empty => None,
            AdfState::Jam => Some(FeederProblem::Jam),
            AdfState::Mispick => Some(FeederProblem::Mispick),
            AdfState::Multipick => Some(FeederProblem::Multipick),
            AdfState::HatchOpen => Some(FeederProblem::HatchOpen),
            AdfState::Other(name) => Some(match StopReason::from_code(name) {
                Some(StopReason::Feeder(problem)) => problem,
                _ => FeederProblem::Unknown(name.clone()),
            }),
        }
    }

    /// Il problema che impedisce di scansionare dall'alimentatore, se c'è.
    pub(super) fn problem(&self) -> Option<EsclError> {
        match self {
            AdfState::Empty => Some(EsclError::FeederEmpty),
            other => other.feeder_problem().map(EsclError::Feeder),
        }
    }
}

impl Serialize for AdfState {
    fn serialize<S: Serializer>(&self, serializer: S) -> Result<S::Ok, S::Error> {
        serializer.serialize_str(self.kind())
    }
}

pub(super) fn parse_status(xml: &str) -> Result<ScannerStatus, EsclError> {
    let doc = xml::parse(xml)?;
    let root = doc.root();
    if root.name() != "ScannerStatus" {
        return Err(EsclError::Xml(format!(
            "atteso ScannerStatus, arrivato {}",
            root.name()
        )));
    }
    let text = |node: xml::Node, name: &str| node.child_text(name).map(String::from);
    let jobs = root
        .child("Jobs")
        .map(|jobs| {
            jobs.children()
                .filter(|n| n.name() == "JobInfo")
                .map(|j| JobInfo {
                    uri: text(j, "JobUri"),
                    uuid: text(j, "JobUuid"),
                    state: text(j, "JobState"),
                    reasons: j.texts(&["JobStateReason"]),
                })
                .collect()
        })
        .unwrap_or_default();
    Ok(ScannerStatus {
        state: text(root, "State").unwrap_or_else(|| "Unknown".into()),
        adf: root.child_text("AdfState").map(AdfState::parse),
        jobs,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::escl::testing::{STATUS_DONE, STATUS_IDLE, status_xml};

    const JOB: &str = "/eSCL/ScanJobs/1c8695d7-be0f-1f08-b161-c8d9d2670e03";

    #[test]
    fn officejet_status() {
        let s = parse_status(STATUS_IDLE).unwrap();
        assert_eq!(s.state, "Idle");
        assert_eq!(s.adf, Some(AdfState::Empty));
        assert!(s.jobs.is_empty());

        let s = parse_status(STATUS_DONE).unwrap();
        assert_eq!(s.state, "Processing");
        let job = s.job(JOB, "1c8695d7-be0f-1f08-b161-c8d9d2670e03").unwrap();
        assert!(!job.interrupted());
        // Si trova anche solo per UUID o solo per percorso
        assert!(s.job("/altro", "1c8695d7-be0f-1f08-b161-c8d9d2670e03").is_some());
        assert!(s.job(JOB, "altro").is_some());
        assert!(s.job("/eSCL/ScanJobs/altro", "altro").is_none());
    }

    fn stop(adf: &str, state: &str, reason: &str) -> StopReason {
        let s = parse_status(&status_xml(adf, Some((JOB, state, reason)))).unwrap();
        let job = s.job(JOB, "x").unwrap();
        assert!(job.interrupted());
        job.stop_reason(s.adf.as_ref())
    }

    #[test]
    fn why_a_job_was_interrupted() {
        let feeder = StopReason::Feeder;
        assert_eq!(
            stop("ScannerAdfJam", "Aborted", "JobFailed"),
            feeder(FeederProblem::Jam)
        );
        assert_eq!(
            stop("ScannerAdfMispick", "Aborted", "AbortedBySystem"),
            feeder(FeederProblem::Mispick)
        );
        assert_eq!(
            stop("ScannerAdfInputTrayOverloaded", "Aborted", "x"),
            feeder(FeederProblem::TrayOverloaded)
        );
        // L'annullamento dal pannello vince anche sullo stato dell'alimentatore
        assert_eq!(
            stop("ScannerAdfJam", "Canceled", "JobCanceledByUser"),
            StopReason::CancelledAtDevice
        );
        assert_eq!(
            stop("ScannerAdfLoaded", "Aborted", "JobCanceledAtDevice"),
            StopReason::CancelledAtDevice
        );
        assert_eq!(
            stop("ScannerAdfLoaded", "Canceled", "AbortedBySystem"),
            StopReason::CancelledAtDevice
        );
        // Motivo del lavoro, se l'alimentatore non dice niente
        assert_eq!(
            stop("ScannerAdfLoaded", "Aborted", "MediaJam"),
            feeder(FeederProblem::Jam)
        );
        let unknown = stop("ScannerAdfLoaded", "Aborted", "AbortedBySystem");
        assert_eq!(unknown, feeder(FeederProblem::Unknown("AbortedBySystem".into())));
        assert_eq!(unknown.to_string(), "problema con l'alimentatore");
    }

    #[test]
    fn adf_states_in_one_table() {
        let cases = [
            ("ScannerAdfLoaded", "loaded"),
            ("ScannerAdfEmpty", "empty"),
            ("ScannerAdfProcessing", "processing"),
            ("ScannerAdfJam", "jam"),
            ("ScannerAdfMispick", "mispick"),
            ("ScannerAdfMultipickDetected", "multipick"),
            ("ScannerAdfHatchOpen", "hatch-open"),
            ("ScannerAdfInputTrayFailed", "other"),
        ];
        for (raw, kind) in cases {
            assert_eq!(AdfState::parse(raw).kind(), kind, "{raw}");
        }
        assert!(AdfState::Loaded.problem().is_none());
        assert!(AdfState::Processing.problem().is_none());
        assert!(matches!(AdfState::Empty.problem(), Some(EsclError::FeederEmpty)));
        let jam = AdfState::Jam.problem().unwrap();
        assert!(matches!(&jam, EsclError::Feeder(FeederProblem::Jam)));
        assert_eq!(jam.to_string(), "un foglio si è inceppato nell'alimentatore");
        assert!(matches!(
            AdfState::Mispick.problem(),
            Some(EsclError::Feeder(FeederProblem::Mispick))
        ));
        assert!(matches!(
            AdfState::Multipick.problem(),
            Some(EsclError::Feeder(FeederProblem::Multipick))
        ));
        assert!(matches!(
            AdfState::HatchOpen.problem(),
            Some(EsclError::Feeder(FeederProblem::HatchOpen))
        ));
        let other = AdfState::parse("ScannerAdfInputTrayFailed").problem().unwrap();
        assert!(matches!(other, EsclError::Feeder(FeederProblem::TrayFailed)));
        // Un codice sconosciuto non compare mai nel messaggio
        let unknown = AdfState::parse("ScannerAdfSomethingNew").problem().unwrap();
        assert_eq!(unknown.to_string(), "problema con l'alimentatore");
        assert!(format!("{unknown:?}").contains("SomethingNew"));
    }

    /// Il contratto con l'interfaccia: `{ state, adf }` e nient'altro.
    #[test]
    fn json_for_the_interface() {
        let s = parse_status(STATUS_DONE).unwrap();
        assert_eq!(
            serde_json::to_value(&s).unwrap(),
            serde_json::json!({ "state": "Processing", "adf": "empty" })
        );
        let s = parse_status(r#"<ScannerStatus><State>Idle</State></ScannerStatus>"#).unwrap();
        assert_eq!(
            serde_json::to_value(&s).unwrap(),
            serde_json::json!({ "state": "Idle", "adf": null })
        );
    }

    #[test]
    fn wrong_or_hostile_documents_are_errors() {
        assert!(matches!(parse_status("<html>"), Err(EsclError::Xml(_))));
        assert!(matches!(
            parse_status(crate::escl::testing::CAPS),
            Err(EsclError::Xml(_))
        ));
        // Né entità esterne né "billion laughs": la DTD è rifiutata
        let xxe = r#"<?xml version="1.0"?><!DOCTYPE s [<!ENTITY x SYSTEM "file:///etc/passwd">]>
            <scan:ScannerStatus xmlns:scan="http://schemas.hp.com/imaging/escl/2011/05/03"><pwg:State>&x;</pwg:State></scan:ScannerStatus>"#;
        assert!(matches!(parse_status(xxe), Err(EsclError::Xml(_))));
        for bad in [
            "",
            "<",
            "<scan:ScannerStatus",
            "\u{0}\u{1}",
            "<a><b></a>",
            &"<a>".repeat(10_000),
        ] {
            assert!(matches!(parse_status(bad), Err(EsclError::Xml(_))), "{bad:.20}");
        }
    }
}
