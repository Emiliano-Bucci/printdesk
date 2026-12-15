# Risposte IPP reali: HP OfficeJet 3830

Corpi HTTP grezzi (`application/ipp`) della stampante di casa, registrati il
15/12/2026 con il vassoio vuoto, durante la prova dal vivo della tappa 2 (Print-Job
vero, poi annullato: nessun foglio è uscito). Li leggono i test in
`../real_responses.rs` con le stesse funzioni dell'app.

| file | richiesta | esito |
|---|---|---|
| status-prima.ipp | Get-Printer-Attributes (fetch_status) | idle · media-empty-report |
| capabilities.ipp | Get-Printer-Attributes (fetch_capabilities) | jpeg, A4 e altri formati, colore e bianco e nero |
| get-jobs-prima / -dopo-validate / -dopo-annulla / -dopo-annulla-5s / -finale(-2).ipp | Get-Jobs which-jobs=not-completed | 0x0000, nessun lavoro |
| validate-job-color.ipp / validate-job-mono.ipp | Validate-Job con gli attributi di print_job_request | 0x0000 |
| print-job-color.ipp | Print-Job, JPEG A4 dell'app | job-id 1 |
| job-status-giroN.ipp | Get-Job-Attributes di job_status | giri 1-2: processing; 3-4: stopped; reasons none |
| job-attributes-giroN.ipp | Get-Job-Attributes con più attributi | job-state-reasons = none |
| status-duranteN.ipp | fetch_status durante il lavoro | 1-2: processing · media-empty-report; 3-4: stopped · media-needed · media-empty-error |
| cancel-job-color.ipp | Cancel-Job | 0x0000 |
| job-status-dopo-annulla.ipp / job-attributes-dopo-annulla.ipp | Get-Job-Attributes | canceled, job-canceled-by-user |
| status-dopo-annulla.ipp | fetch_status | idle · media-empty-report |
| get-jobs-controllo.ipp | Get-Jobs which-jobs=completed | job 1 "prova.pdf", canceled |
