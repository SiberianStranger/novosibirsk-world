# Transfer of PastVu archive

On November 29, 2026 at 01:59:32 Moscow time, the queue was resumed after resource conversion was completed. At launch, SQLite passed `quick_check`. There were 1,879 ready cards in the database and 18,676 pending. Old process PID 54756 exited normally after requesting to free the slot. There were no other writers present during the review. The previous stop marker is stored in `local/research/pastvu-stop-yield-20261129.txt`.

A new background process PID 26332 started from PowerShell PID 54192. The first batch received observer PID 45024 and writer PID 17592, these two numbers change after each batch. The launch is associated with a live Codex session. The Windows limiter gives the batch 128 MiB. Four consecutive attempts constitute a game, then the slot is freed for 25 seconds. Before launch there were 930 MiB of free physical memory and 3367 MiB of free system commit. When the stock falls, the current check of the limiter decides.

The first game ended at 01:59:54 Moscow time. The report recorded 1883 saved cards and coverage at a distance strictly less than 538.163 m. The peak commit of the task was 26.5 MiB. At 02:00:19, the limiter delayed the second batch with 485 MiB of free physical memory. After 10 seconds the batch started at 542 MiB. The first six new files have their sizes and SHA-256 checked.

Direct sampling and the regional gallery previously yielded the same set of 20,482 georeferenced cards. Separately, 73 cards without coordinates were found. Downloading is carried out according to the distance from the center of the Lenin monument, ready-made cards are excluded from the queue. The archive contains images for public viewing, original cards, comments, edit history, hashes and three visual tag files `labels/luna0.jsonl`, `labels/luna1.jsonl`, `labels/luna2.jsonl`. The archive files are located in `local/research/pastvu/` and are excluded from Git. A limit of 3,000,000,000 bytes is observed, with some room for labels and SQLite. The basis for saving published materials on your computer is specified in clause 1.20. [PastVu rules](https://docs.pastvu.com/rules), [operational protocol](../../docs/research/pastvu.md).

## Stop and report

The commands are executed from the `C:/!Claude/NovosibirskWorld` project directory. For a regular stop, create a marker. The first command below stops the download, the next two show the log and the last completed report. The `operator_stop` entry at the end of the log confirms exit. The empty output of the last command confirms that there is no background process or project writer. When resuming, store the matched token separately after checking SQLite and live processes.

```powershell
New-Item -ItemType File -Force local/research/pastvu/.stop
Get-Content local/research/pastvu-pump.jsonl -Tail 4
Get-Content local/research/pastvu/report.json
Get-CimInstance Win32_Process | Where-Object { $_.Name -eq 'python.exe' -and $_.CommandLine -match 'pastvu_(archive|pump)\.py' }
```

The launch after checking and transferring the token is performed by `python -I -S -u tools/geo/pastvu_pump.py --batch-count 4`. HTTP 429, other PastVu failures, queue exhaustion, and byte limit terminate the background loop. The log records the background process number, owner, batch, and reason for stopping. The commit peaks and slot failure reasons are in `local/qa/host-budget.jsonl`.

## November 29 restart at 13:47 Moscow time

The latest stop marker was preserved in `local/research/`. SQLite passed `quick_check`, and the prelaunch query showed 1,983 saved cards and 18,572 pending. The restarted pump is PID 2588, owned by PowerShell PID 3200 in the live Codex tool session. The first batch used supervisor PID 23800 and writer PID 21168. Use the logs for subsequent worker PIDs and the `.stop` marker for a normal stop.

The first batch saved four cards in ascending distance, reaching 1,987 saved, 18,568 pending and an exclusive complete radius of 575.4146 m. Sizes and SHA-256 hashes matched for all four new JPEGs. Their card, comment and history responses parsed successfully. The archive occupied about 294 MB. Admission was granted with 1,193 MiB of available RAM and 11,067 MiB of system commit headroom, and the worker peaked at 26.5 MiB of its 128 MiB limit. The shared slot was released for 25 seconds after the batch. Classifiers can read the manifest independently and write to their assigned label files.

The pump deferred twice while another task held the shared slot. The second batch finished at 13:49:13 Moscow time, reaching 1,991 saved and 18,564 pending with an exclusive complete radius of 577.4128 m. The compiler then acquired the slot during the scheduled yield.

## November 29 recovery at 15:40 Moscow time

The previous pump stopped at 14:43 after its 60-second batch timeout. Its last completed report showed 2,243 saved cards, and three more had committed before the timeout. No previous writer or supervisor was present at recovery. A read-only manifest check passed and confirmed 2,246 saved and 18,309 pending. The archive occupied 341,403,464 bytes and the stop marker was absent.

Pump PID 24468 restarted at 15:40:36 under PowerShell PID 29952. The first guard PID was 22596 and writer PID 28364. Admission recorded 2,125 MiB of available RAM and 8,664 MiB of system commit headroom. The first batch finished at 15:40:58 with 2,250 saved, 18,305 pending, an exclusive complete radius of 711.9612 m and 341,877,625 bytes under the unchanged 3,000,000,000-byte archive ceiling. Peak job commit was 26.6 MiB. All four new JPEGs matched their SQLite sizes and SHA-256 values, and their source card, comment and history JSON parsed.

Classification shards Luna0, Luna1 and Luna2 had 648, 460 and 624 labels respectively. Each file parsed with unique CIDs assigned by `cid % 3`. Read-only classification can proceed independently. Guarded contact sheet generation and label commits share the same Windows slot with the download batches. The pump releases that slot for 25 seconds after `batch_finished`. Keep all imagery and working contact sheets local.

## November 29 timeout recovery at 17:24 Moscow time

The 15:40 pump stopped on a batch timeout at 16:56:42. At 17:24, SQLite passed `quick_check` and held 2,611 saved cards. The report from the last completed batch was one card behind. No prior writer was running. Pump PID 32344 started at 17:24:44 under owner PID 23984 and deferred twice for another job before receiving the shared slot.

The updated pump releases the guarded job on timeout, reads the committed manifest and waits 30, 60 or 120 seconds before retrying the ordered pending queue. A fourth consecutive timeout ends the run. A successful batch resets that counter. Server stops such as HTTP 429 still end the loop. Three Windows tests simulated a partial SQLite commit and restart, exhaustion of the retry limit, and a terminal worker exit.

The first two live batches finished at 17:25:39 and 17:26:26. The archive reached 2,619 saved and 17,936 pending, with complete coverage strictly below 815.7573 m and 403,469,558 bytes charged to the 3 GB ceiling. Independent checks confirmed all eight JPEG hashes and byte counts, parsed the three source responses for each card and passed SQLite `quick_check`. The two jobs peaked at 26.7 and 26.6 MiB under the 128 MiB cap. A compiler used the scheduled yield between them.
