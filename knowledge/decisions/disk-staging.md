# Disk staging and output integrity

## Incident findings

The main and extension worktrees accounted for approximately **7.20 GiB** of NTFS storage in the inventory. The largest measured directories were desktop staging and releases at **5.12 GiB** and local research at **1.11 GiB**. The QA directory accounted for **182 MiB**, screenshots for **151 MiB**, and `node_modules` for **88 MiB**. These directory measurements describe retained storage at inspection time.

The reported `dif` files were absent from TEMP when inspected. A three-second process I/O sample showed approximately 32 KB for Codex, 35 MB for Robocopy, and 12 MB for ChatGPT. Those counters aggregate process I/O across paths and cannot identify which process created the missing files. Their origin remains undetermined.

Two zero-byte files were restored. The automatic approval review rejected the proposed cleanup, and no files were removed during that attempt.

## Output handling

- Before a build, export, copy, or archive, check free space on each volume that will hold temporary or final output. Account for staging, retained copies, and the new output at the same time. Stop before opening the final path if the planned writes do not fit.
- Stage a replacement beside its destination on the same volume. Complete and close the temporary file, then verify its expected format, nonzero length, and checksum when applicable. Replace the final path atomically so a write failure preserves the prior usable file.
- Record the destination, estimated and actual sizes, and result. Investigate an unexplained temporary file while it exists by recording its full path, timestamps, and a path-aware I/O trace. Process totals alone leave attribution unresolved.
