# Verified external Baza dispatches

`scripts/baza-dispatch-receipts.py` links the separately hosted Baza dispatcher to the CRM dispatch ledger. Install it separately as root tooling on the source guest, CRM guest and their hypervisor after CI. It is not a web runtime patch and needs no telephony restart.

Only `export` jobs in `verified` or `done` state with a loaded provider receipt, zero duplicates and an exact accepted/inserted count are exported. Jobs still being reconciled do not qualify. Only phone identifiers and technical receipt metadata cross the private guest-agent channel; credentials, names and addresses do not. Relay output contains counts only. There are no provider upload calls.

The CRM importer requires one matching active base/sheet/project configuration and maps phones through the canonical client index. It records real external sends as `BD-BAZA-<source-job-id>` jobs and `sent` items, plus a `baza-dispatch-receipt-<source-job-id>` audit setting containing the source upload ID and receipt fingerprint. A transaction makes replay idempotent and rejects a conflicting receipt. Unmatched phones are counted, never used to create clients. Existing ownership, client sheets and orders are preserved.

Pending Skorozvon transfers for matched phones may have their failed dispatch evidence replaced with the verified receipt. Only the `Создан не из Проекта` reason is removed. Their state stays pending for the normal intake worker to re-evaluate all current operator/owner/order/protected-sheet checks. Explicitly rejected, duplicate or imported transfers are untouched. This does not grant administrator approval.

The relay runs with administrative guest-agent access. Pass source/target VM IDs, database paths, guest script path and a documented cutover timestamp explicitly; never commit deployment addresses or client data. Use a single-instance systemd oneshot and timer, with private stdout limited to the relay summary. Back up the CRM database before the first import. Do not run `export` to a public log: its output contains phone identifiers.

Example commands with administrator-supplied values:

```sh
python3 scripts/baza-dispatch-receipts.py relay --source-vm SOURCE_VM --target-vm TARGET_VM --source-db SOURCE_DB --target-db CRM_DB --guest-script INSTALLED_SCRIPT --since CUTOVER_ISO_DATE
python3 tests/baza-dispatch-receipts.py
```

Rollback: disable the relay timer and retain imported receipt evidence and audit rows. Do not delete dispatch history or restore the shared CRM database to undo code. A project ID change naturally excludes old-cycle receipt jobs from the existing project-membership check.

The additive `baza_dispatch_receipts` table also retains verified phone evidence for clients with no matching CRM card. The normal project-membership check can consult it for the same active base/sheet/project. This avoids making a pre-existing CRM card a prerequisite for a legitimate external dispatch. Existing audit markers are replayed once to backfill this evidence without duplicating ledger items. Installing the relay before the runtime is safe; older releases ignore the new table.
