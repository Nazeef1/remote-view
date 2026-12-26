# Remote view

US stores with existing cameras and DVRs, watched by a team in India.

- **arch 1** (`docs/architecture/arch1.jpeg`): the full concept. Mini PC per store with Frigate, alerts, cloud, dashboard.
- **arch 2** (`docs/architecture/arch2.jpeg`): first prototype. No mini PC, live view only: go2rtc + Tailscale on the store's own PC.

Now: arch 2, with the laptop in the UAE as the store and one person watching from India. Plan: `docs/Sazko_Arch2_Test_Plan_2026-12-25.pdf`.

## Folders
- `store/` everything that runs on the store PC
- `docs/` diagrams, test plan PDF and the script that builds it
- `lab-notebook/` one entry per session, test results in `results/`
- `test-media/` original clips, turned into fake DVR channels by `store/make_media.sh`

## Run the store (PowerShell, in `store/`)
```
powershell -ExecutionPolicy Bypass -File .\start.ps1          # on Tailscale, for India
powershell -ExecutionPolicy Bypass -File .\start.ps1 -Local   # test on this PC only
powershell -ExecutionPolicy Bypass -File .\stop.ps1
node test_page.mjs <address> n=4 15                           # opens the page and prints speed, loss, freezes
node run_test.mjs                                             # India test: viewer opens /?test, this PC runs it and saves the results
node run_test.mjs --rehearse                                  # short dry run, viewer on this PC, no webcam, no Wi-Fi drop
```
Login: user `ops`, password in `store/store.env` (never commit or put in documents).

If this folder moves, run `setup_admin.ps1` again: the firewall rule is tied to the location of go2rtc.exe.
Real DVR: put its RTSP addresses in `go2rtc.yaml` and start with `-NoFakeDvr`.

Test mode: `run_test.mjs` writes `www/control.json`, the page (`www/test.js`) follows it and sends its measurements inside the address of the same request. go2rtc logs those requests (`logs/go2rtc.err`), and `run_test.mjs` reads them there. No extra port.
