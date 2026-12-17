//! Strumenti per i test: un finto server HTTP e, sopra, una finta stampante.
//! I test d'integrazione dell'app contro la finta stampante sono in `printer_tests`.

pub mod fake_http;
pub mod fake_printer;
pub mod fake_slots;

mod printer_tests;
mod real_responses;
mod slot_tests;
mod temp_scan_tests;
