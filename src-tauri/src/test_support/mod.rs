//! Strumenti per i test: un finto server HTTP e, sopra, una finta stampante.
//! I test d'integrazione dell'app contro la finta stampante sono in `printer_tests`.

pub mod fake_http;
pub mod fake_printer;

mod printer_tests;
mod real_responses;
