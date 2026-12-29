# Production releases

The source of truth is `timurub02-lang/SM`, branch `main`. Publish changes through GitHub; do not clone dependencies or build inside `/srv/crm/releases`. The package includes the seven existing background synchronization jobs, bundled with their imports, so their systemd services keep working without the source checkout.

The `CRM build and release` workflow builds with Node 24.21.0, the npm lockfile and `CRM_RUNTIME=miran`. It runs authentication, telephony, Oktell and deployment checks against temporary synthetic databases. These checks never place a call. Branches and pull requests build without publishing. A successful main build publishes `crm-<full commit SHA>` with `crm-runtime.tgz` and `SHA256SUMS`. Workflow artifacts expire after seven days; release assets remain in GitHub.

VM100 pulls the release over HTTPS every five minutes. Public repositories work without a token; private repositories require the read-only credential described below. Actions need no inbound SSH access. Only a release matching the latest main commit is eligible. A local lock serializes installations. Active calls defer installation. Downloads have size and checksum checks; archive traversal, links, environment files and Git metadata are rejected. The service remains on the old version until the new runtime is ready. Its existing environment, database, recordings and Oktell bridge stay outside the runtime package.

Without the separately installed blue-green infrastructure below, the installer makes a consistent SQLite backup at `/srv/crm/backups/deploy-latest.sqlite`, atomically changes `/srv/crm/current`, restarts `sm-crm`, and verifies the login HTML and JavaScript. Failure restores the previous runtime. A code rollback does not restore or downgrade the database: schema migrations must remain compatible with the two preceding application versions. A breaking migration needs its own maintenance procedure.

`/srv/crm/releases` contains the active runtime and two previous successful runtimes. Each includes all its runtime dependencies. Immutable browser assets from the preceding two releases are included for tabs opened before publication. Only recognized, marked runtime directories are automatically pruned. Unknown directories are never silently deleted. A legacy manual publication outside this scheme stops automatic deployment until its source is reconciled.

Operations on VM100:

```sh
systemctl start sm-crm-deploy
systemctl status sm-crm-deploy.timer
journalctl -u sm-crm-deploy -n 50
cat /srv/crm/deploy-state.json
touch /srv/crm/deploy-paused
/usr/local/sbin/deploy-sm-crm --rollback saved-<full-commit-sha>
# After resolving the cause and deciding to resume automatic updates:
rm /srv/crm/deploy-paused
```

Choose rollback names exactly from `history` in the state file. A manual rollback pauses automatic deployment so the next check cannot immediately undo it. During the initial migration the legacy source trees and Git metadata are archived outside `releases`; they are recovery material, not installed builds. The current source and recovered Git history are also saved on the administrator's workstation.

The installer and systemd units are installed by an administrator. A repository update does not replace root-owned deployment tooling automatically. Changes to this tooling must be reviewed and installed separately.

The installer reads `/deployment-state` on the private Oktell bridge socket. Its `busy` flag covers all browser sessions, including pending connection changes and unexpired call grants. Install the matching bridge and installer together; a missing or malformed aggregate response stops deployment. These files require separate installation; the CRM runtime release does not update them.

The existing `sync-base` job also imports native T1 call changes using `/pilot-changes?after=<sequence>` on the private bridge socket. Install the matching bridge before deploying a runtime that uses this endpoint. The durable bridge journal retains updates beyond the last 100 calls; CRM advances its saved cursor only after a whole batch is processed. `oktell-history-health` in CRM settings records success or failure separately from base distribution. This job does not initiate calls. A restored bridge journal behind the saved CRM cursor stops synchronization and requires reconciliation; do not reset the cursor blindly or discard the bridge SQLite journal during an update.

CRM base delivery uses the private `/delivery` bridge endpoint and CRM-owned SQL objects from `scripts/oktell-bridge/delivery-schema.sql`. Install the schema, an explicitly configured source binding, and the four narrow `w_crm_delivery_state`, `w_crm_delivery_import`, `w_crm_delivery_cancel`, `w_crm_delivery_complete` allowlist entries before installing the matching bridge (including `delivery-control.cjs`) and runtime. Back up configuration and databases; reload Oktell only after both native tasks and sessions, and all browser phones, are idle. Do not write native A_* tables.

Admins select a CRM base/sheet/count, review exclusions, then confirm a version-bound batch. Native receipts make uncertain-response retries idempotent. Uploading does not start calls. The runtime supports receipt-bound handoff on a confirmed answer. Install `sql/t1-delivery-source.sql` before attaching the external source through the native client; IDs must not overlap the diagnostic history. Upload alone never attaches the source or starts the task. Cancellation is allowed only while the source is unattached and the task idle, because removing SQL rows does not remove already queued native calls. Reservations remain until confirmed cancellation or explicit completion. Completion requires a paused native task, no sessions, terminal native results or three distinct native attempts for every T1 batch member, and CRM history caught up to the exact bridge checkpoint. The combined cap is proven from native history, excluding administrative results and repeated rows for the same call chain. Archived source identities and receipts are retained, so an old response cannot revive a completed batch. This completion path is restricted to the exact T1 external-source binding; its view and custom selector must be installed together. This is not proof of live-call readiness.

Confirmed operator outcomes «Нет ответа» and «Робот-защитник» add membership in the separate CRM follow-up queue, displayed in the delivery dialog. This queue is never automatically uploaded or dialed. It neither moves the client out of their current sheet nor changes ownership. Repeated history synchronization is idempotent. Raw native no-answer events are not equivalent to a selected operator outcome.


## Blue-green web publication

Install this infrastructure separately after the PR and main CI pass. Merging does not change root-owned services. Both web slots use the same database and session store; this requires additive schema and API changes compatible with two preceding releases. Incompatible schema, secrets, bridge or job changes still need their own maintenance procedure. The active-call guard remains enabled.

The installer starts a pinned web/snapshot pair (blue 3000/3101, green 3002/3102), checks snapshot readiness and login/JavaScript, then reloads Nginx to select the new web upstream. All CRM routes on both domains, including telephony authorization and the authenticated webhook, must use `sm_crm_web`. External phone WebSockets continue to use their existing independent bridge/PBX upstreams. Single-instance imports and derived-data workers remain outside the slots. At least 4 GiB available memory is required before starting the candidate; web slots are bounded to 3 GiB each, snapshot slots to 1 GiB each. This check is a launch admission threshold, not a capacity certification.

`blue-green.json` records active and draining slots; `blue-green-pending.json` is a durable recovery journal. A crash before the journal is removed restores traffic, current and worker code to the retained old release, and pauses publication. It never overwrites the database. A failed post-switch check similarly returns traffic to the still-running old process. The shared `/srv/crm/static` tree serves immutable assets across switching and rollback, with collision detection and current-plus-two retention. Active/draining releases are additionally protected.

The old slot remains alive until all routing workers from before the reload exit. This deliberately covers buffered POST bodies that have not yet opened an upstream connection. Without the private router below, these are public Nginx workers, and persistent phone tunnels can defer slot reuse. Do not set a global short `worker_shutdown_timeout` or kill old workers. Retained slots use infinite graceful stop timeouts and no forced SIGKILL. A current release reports `Already current` even if old connections remain; an actual pending update still checks calls and draining requests.

A manual rollback to the retained live slot can switch traffic back before that drain completes, after the usual call guard and health check. It reuses the existing process and preserves whether it is a legacy service. Preparing an unrelated third release still waits for a free slot.

### Private publication router: leave phone connections alone

Install `deploy/sm-crm-router.service` and `deploy/sm-crm-router.conf` separately after CI passes. This is a second Nginx master, using only loopback ports3098 (CRM traffic) and3097 (release probe). Public vhosts keep their TLS, authentication, request limits, header restrictions and phone routes. Their stable `sm_crm_web` upstream points to127.0.0.1:3098. `/phone/ws`, `/oktell-phone/ws` and the native7443 listener continue directly to their existing PBX/bridge destinations, outside this router.

The presence of `/etc/nginx/sm-crm-router/nginx.conf` selects router mode in the installer. It writes `/etc/nginx/sm-crm-router/upstream.conf`, validates that configuration, reloads **only** `sm-crm-router`, verifies the3097 release probe, and tracks workers from `/run/sm-crm-router/nginx.pid`. Failure to read that PID or pass health checks stops the switch; it never falls back to reloading public Nginx. Active calls, grants and connection changes retain the existing aggregate guard, including the second check immediately before switching traffic. Slow saves/uploads through the private router still retain the old slot. An upload buffered by the unchanged public proxy reaches whichever healthy slot is current when its body is complete.

One-time migration on VM100 (not an application runtime edit):

1. Hold `/run/lock/sm-crm-deploy.lock`, record the current/deploy/slot state, and back up the installer, public upstream file and service/configuration outside releases. Ensure ports3097/3098 are unused. Do not change the application `current` link manually.
2. Install the unit at `/etc/systemd/system/sm-crm-router.service` and configuration at `/etc/nginx/sm-crm-router/nginx.conf`. Prepare its `upstream.conf` for the exact **already active** slot, including the3097 release probe. Start the router and check its loopback page/assets and probe before changing public routing.
3. Record all existing public Nginx worker identities, replace only `/etc/nginx/conf.d/sm-crm-upstream.conf` with `upstream sm_crm_web { server 127.0.0.1:3098; }`, validate and gracefully reload public Nginx once. Preserve every public vhost and phone location. New CRM traffic now uses the private router; existing requests and tunnels continue on their old processes.
4. Wait for the recorded old public workers to finish before changing drain accounting. On this initial migration only, an existing native control connection may need one final, narrowly verified reconnect **with no active calls or pending grants**; never terminate a worker or a customer conversation. Do not replace the stored worker list to pretend requests have drained. If other requests or phone sessions remain, keep their old slots alive and wait. Once all recorded public workers have exited, the original installer can reap its existing drain normally.
5. Install the reviewed installer atomically only after that transition is complete. The code must match the successful GitHub commit; keep token configuration and unit drop-ins unchanged. Let it publish the current-main release normally. Verify actual SHA, both domains, assets and auth/webhook status; record that public Nginx workers, bridge PID and native TCP connection remain unchanged during the application switch and subsequent timer checks.

If any migration check fails, restore the backed-up public upstream and installer under the lock, validate and reload public Nginx back to the retained healthy slot. Keep the private router running until its existing requests finish; do not force-stop it. Leave publication paused on an incomplete transition. No database restore is part of this rollback. Ordinary application rollback in router mode uses the same private router and leaves phone tunnels untouched.

`python3 tests/blue-green-http.py --router` uses two isolated Nginx masters and synthetic HTTP/SQLite services: a persistent upgraded phone connection survives consecutive publications and rollback, public workers remain unchanged, a slow private upload retains its slot, a public buffered upload completes on the new version, and active-call state defers activation. This makes no real calls or production writes.

Separate initial installation on MIRAN / VM100:

1. Pause publication, wait for the existing installer to finish, and hold `/run/lock/sm-crm-deploy.lock` for all configuration changes. Record current/state, service definitions and enabled state; back up installer, units and both Nginx vhosts outside releases. Confirm current and state agree, and that ports 3002/3102/3099 are free. Do not restart the running web, snapshot or phone bridge.
2. Install the reviewed `deploy/sm-crm-web@.service`, `deploy/sm-crm-snapshot@.service`, `deploy/sm-crm-deploy.service` and `scripts/deploy-crm.py` at their existing systemd/installer locations. Keep existing installer credential drop-ins. Compare existing web/snapshot options with templates and preserve required environment/hardening flags. Secrets stay in `/etc/sm-crm.env`; slot environment files contain only ports and the paired snapshot origin.
3. Pin the existing legacy web and snapshot units to the **exact current release path**, through drop-ins setting WorkingDirectory and ExecStart, without restarting them. Add `TimeoutStopSec=infinity`, `SendSIGKILL=no`, and `SuccessExitStatus=143`. This lets recovery survive reboot during the first drain. Run `systemctl daemon-reload` and verify units. The installer disables these legacy units only after the first drain; subsequently inspect `sm-crm-web@blue/green` and paired snapshot units instead of `sm-crm`.
4. Prepare the managed upstream file for the initial blue port 3000. In both `crm.smanalytics.ru` and `smcrm.ru` vhosts replace only `http://127.0.0.1:3000` with `http://sm_crm_web`, preserving URI suffixes, auth headers and every phone WebSocket route. Add a `location ^~ /_next/static/` serving `/srv/crm/static/`; populate this tree from current/history before reload. Permissions must allow Nginx to read these public files. Keep this change under the same lock; run `nginx -t`.
5. Run the installer's `--init-blue-green` under its normal lock with publication still paused. It validates current, publishes static files, reloads Nginx to the existing blue process and records the initial slot. Check both domains, assets, protected webhook, unchanged bridge PID and the loopback-only `127.0.0.1:3099/login` response header `X-SM-Release`. Never expose the probe listener publicly.
6. After acceptance, remove only this maintenance's pause and let the normal installer select the successful current-main GitHub package. Check actual current/state, slot state, public pages/assets, authenticated reads and safe webhook probes. Monitor HTTP errors throughout switching. No runtime build or dependency installation occurs on production. Real call tests need explicit authorization.

`python3 tests/blue-green.py` exercises recovery, failure rollback, slot protection, drain and immutable assets. `python3 tests/blue-green-http.py` requires Linux and Nginx: it runs isolated listeners/SQLite, continuous GET/POST traffic, a buffered upload and upgraded connection through cutover and rollback. It creates no real calls or customer records. `node --experimental-strip-types tests/blue-green-runtime.mjs` starts two real web processes with synthetic SQLite and checks shared sessions, an already-loaded form saved through the other process, 33 concurrent/batched writes, cross-process SSE/reconnect and session revocation. Existing runtime suites additionally cover paired snapshot authorization. These checks do not certify every old UI version or 100-operator capacity; validate affected API compatibility for each release.

## Additional CRM domain

`CRM_ORIGIN` remains an exact trusted origin. `CRM_ADDITIONAL_ORIGINS` is an optional comma-separated list of additional exact origins (no wildcards, paths or trailing slashes); empty entries do not authorize requests. Set it in `/etc/sm-crm.env` for CRM and the separate bridge service environment for browser SIP. The bridge retains `https://crm.smanalytics.ru` as its default origin. Cross-site HTTP mutations remain rejected.

For `https://smcrm.ru`, install its DNS A record, ACME certificate and nginx virtual host separately, including both authenticated WebSocket locations with their exact Origin checks. Keep the old virtual host during migration. Configure `CRM_PUBLIC_URL=https://smcrm.ru` for generated redemption links. Sessions are host-only: staff sign in again on the new domain. Bridge code and its environment need separate installation while operator sessions and calls are idle, as described in `scripts/oktell-bridge/README.md`.

### Temporary LV incoming import

`sync-lv-incoming.mjs` polls LV incoming requests in its own service/timer, independently of the SK importer. It is disabled unless settings `lv-incoming-import` contains `{ "tollFreeEnabled": true, "statusId": 58, "excludeIds": [] }`. It imports only calls explicitly marked in LV for 8-800-444-23-26 or 8-800-505-60-55. Leave the old `enabled` flag absent or false so rolling back cannot enable unrestricted imports. It uses the existing `lv-warehouse` credentials for read-only API requests. Older releases ran it inside `sync-sk-orders.mjs`; follow the after-shift migration below when separating the jobs.

Before enabling after a manual transfer, seed `lv_incoming_imports(id,request_id,at)` from the verified manual transfer journal, including source IDs merged into one request. Otherwise a merged source ID cannot be inferred from the request ID alone. Preserve the ledger when disabling/re-enabling. The importer does not create clients/orders, change ownership, or close/update records in LV. It assigns known clients to their current CRM owner and otherwise uses a uniquely matched LV operator; unassigned requests enter the shared queue. Name/phone/operator conflicts remain in `lv-incoming-health.review` for manual resolution. Existing closed requests are never reopened. `lv-incoming-health` records each pass and sanitized failures.

## Private release access (ALE-35)

Do not change repository visibility until the server-side tooling and recovery path have been verified. Merging this change alone does not install the new root-owned installer. The existing call guard, checksum, backup, health rollback and current-plus-two retention rules still apply. Never enable a disabled synchronization timer as part of this work.

Use a dedicated expiring fine-grained GitHub token owned by an account with access to `timurub02-lang/SM`. Select **only SM**, **Contents: read-only** and the automatic Metadata read permission; grant no write, administration or workflow permission. Do not copy the interactive ChatGPT connector token to production. Track the token owner and expiry in the administrator's credential inventory, not the token value. GitHub documents the required permission and binary API behavior at https://docs.github.com/en/rest/releases/assets#get-a-release-asset.

Install the credential on VM100 as `/etc/sm-crm/github-token`, a regular root-owned file with mode 0600, in a root-owned mode-0700 directory. Transfer its value through an approved secret manager or a protected interactive input; never paste it into a shell command, Git, a ticket, chat, an environment variable value or a log. The installer rejects symlinks, group/other permissions, non-root ownership and malformed tokens. Backups of this directory require equivalent protection.

Keep the default service usable for public releases. Opt in with a separate root-owned systemd drop-in at `/etc/systemd/system/sm-crm-deploy.service.d/github.conf`:

```ini
[Service]
Environment=SM_CRM_GITHUB_TOKEN_FILE=/etc/sm-crm/github-token
```

The environment contains a path only. Once configured, a missing or unsafe credential fails closed; there is no anonymous fallback. Local CRM health checks do not read the credential. Metadata and assets use the repository's GitHub API endpoint; assets request `application/octet-stream`. Authorization is removed on every redirect, HTTPS downgrade and URL credentials are rejected, and transport errors omit response bodies and signed URLs.

### Separate installation and acceptance

1. Record the current installer checksum, service/drop-ins, timer enablement, `deploy-state.json` and `current` target. Preserve a root-only copy of the installed deployment tooling. Create `/srv/crm/deploy-paused` so an automatic run cannot start a new installation during the tooling change; wait for any already-running deploy service to finish.
2. Install the reviewed `scripts/deploy-crm.py` as root-owned mode 0755 at `/usr/local/sbin/deploy-sm-crm`. Install the protected credential and path-only drop-in, then run `systemctl daemon-reload`. Do not restart CRM, the bridge or synchronization services merely to change this tooling.
3. Verify token validity, expiry and repository scope with the credential owner. Use an existing owner-approved private fixture repository, or obtain approval before creating one. Its owner supplies a separate short-lived credential scoped only to that fixture (Contents: read and automatic Metadata read). Never expand the permanent SM credential scope. Import the reviewed installer without running deployment, set its API constant to the fixture endpoint only in that probe process, and use a separate root-owned 0600 credential file. Validate authenticated private metadata and binary download, and verify unauthenticated denial for the same asset API endpoint; never record the credential or signed URL. A public SM asset alone does not prove access to protected assets. Preserve the fixture result and checksums as acceptance evidence. Remove the temporary fixture credential and have its owner revoke it after acceptance.
4. When proceeding with a normal approved deployment, remove the pause only if it was introduced by this maintenance, start `sm-crm-deploy` and let the unchanged active-call guard decide whether installation can proceed. A deferred update is not a successful installation. Check journal, current target, state, public application assets and the affected CRM scenario.
5. Test rollback to an exact retained history entry during an approved idle window using the command above; it must pause automatic updates. Verify application health and state, then explicitly decide whether to resume. Code rollback does not downgrade SQLite. Do not bypass a failed call guard to complete acceptance.
6. Preserve the original timer enablement. Record installed tooling checksum, accepted release SHA, protected-download proof, update/rollback results and credential expiry (never its value) in ALE-35. Until these pass, ALE-35 remains incomplete and ALE-36 remains blocked.

### Rotation and recovery

Create a replacement token with the same narrow scope before expiry. Place it in a new root-owned mode-0600 regular file in the same protected directory; atomically rename it over `github-token`. No CRM restart or systemd reload is needed when the path is unchanged. Verify an authenticated download before revoking the old token. Keep the old token available only in the approved secret manager until the replacement is accepted, then revoke it.

HTTP 401/403/404 or an expired/missing credential must leave the running runtime intact. Pause deployments, repair/rotate the credential and retry. Do not broaden permissions or remove authentication to hide the failure. The current and two retained runtimes remain available for guarded local rollback without GitHub access.

If the new installer itself fails, retain the pause and restore the saved root-owned tooling and drop-in, then daemon-reload. A legacy anonymous installer cannot deploy from a private repository; use local guarded rollback while fixing private access. Do not delete installed runtimes, restore SQLite over live data or change repository visibility as an automatic recovery action.


## CRM refresh, history and local maintenance (November 2026)

The browser opts into `transport=compact-v1`. Legacy GET/POST contracts remain available for open older tabs. The compact transport excludes imported history and raw import columns; history is authorized and paginated independently. Conditional snapshots return changed entities with complete ordered ID lists (including removals); a missing/evicted base returns a full compact snapshot. The cache is scoped to the authenticated account. SSE `/api/crm/changes` publishes only a durable revision, never record identifiers; SQLite triggers also observe external importers. Reconnection, visibility changes and the existing 30-second fallback recover missed notifications. Writes and ordinary form edits do not discard queued refreshes.

`GET /api/crm?list=orders|mine&view=...&page=0` filters and paginates on the server (50 rows), using the same business selectors as the UI. The cross-section working index remains in the compact snapshot for counters, tasks, premiums and bulk printing; this is not SQL LIMIT pagination of every business calculation. The separate base and history endpoints page their own data. Search and bulk operations retain their whole-list scope. Client calendar filters carry the browser's IANA time zone. Scoped order creation/editing reads and reconciles the affected client and their orders, retaining operator-wide sales statistics where the retention rule requires them. Other clients' reminders cannot be pruned by that bounded save.

The new `sync-maintenance.mjs` is an **eighth** packaged job. It applies the existing local deadline, retention and reminder functions; it has no external dispatch/import or telephony work. Additive event/query indexes and revision triggers do not alter stored customer JSON and remain compatible with older runtimes.

Install separately on VM100, in the single coordinated publication window:

1. Record current/state, installer checksum, service drop-ins and all timer enablement. Preserve a root-only copy of the installer and any replaced unit files. Wait for an active deploy to finish. A temporary `deploy-paused` file is only for tooling maintenance; remove it only if this window created it.
2. Install the reviewed `scripts/deploy-crm.py` as `/usr/local/sbin/deploy-sm-crm` (root:root 0755) **before releasing the eight-job package**. It validates exact seven-job legacy and eight-job maintenance manifests, so retained rollback packages remain accepted. Do not change GitHub credential/visibility configuration in this rollout.
3. Install `scripts/systemd/sm-crm-maintenance.service` and `.timer` in `/etc/systemd/system/` (root:root 0644). Install a separate `sm-crm.service.d/maintenance.conf` with `[Service]` and `Environment=CRM_MAINTENANCE_WORKER=1`. Run daemon-reload; the normal guarded deployment will restart CRM. Do not manually modify `current` or restart the bridge.
4. After the new release is installed, enable/start **only** the new maintenance timer. Its ConditionPathExists skips legacy releases. The five-second schedule never overlaps itself. Existing disabled integration timers stay disabled. Verify a successful maintenance run and the aggregate `crm-maintenance-health` timestamp/duration, then check the new web runtime. No customer rows or secrets are needed for health verification.
5. The web runtime skips global maintenance only while the flag is set **and** the last successful worker heartbeat is less than 30 seconds old. Missing, failed or stale health falls back to the legacy reconciliation path; scoped writes always enforce their client/order rules synchronously. A failed worker must be investigated even though this fallback preserves correctness.
6. Verify exact installed SHA, public HTML/JavaScript, two-user refresh, scoped creation/save, history pages, filtering/search, concurrent version conflicts and dirty-form preservation. Record comparable before/after timing and encoded/decoded payload size separately from external import lag. Follow the normal guard and rollback procedure; never bypass a call guard. On rollback, the new timer skips releases without the job and older code ignores the environment flag.

Base administration summaries also use additive expression indexes, initialized by the first authorized base-summary read. They retain the original base/sheet/owner and Moscow-date rules, including legacy source fallback, and update with ordinary client writes/imports. The date is evaluated from an indexed raw timestamp so legacy values cannot make index creation non-deterministic. Initial index construction is a one-time SQLite write; verify the first base read separately from warm timings. Older retained runtimes can ignore these indexes; no unit, installer or job-count change is required.

## Memory protection on the 8 GiB VM

Install `scripts/systemd/sm-crm-memory.conf` separately as `/etc/systemd/system/sm-crm.service.d/memory.conf`, after checking for existing `NODE_OPTIONS` that must be retained. Back up an existing drop-in first. Run `systemctl daemon-reload`; apply the environment at the next guarded CRM deployment (do not interrupt active calls). The 1.5 GiB V8 heap limit triggers collection before the 8 GiB machine is exhausted; glibc arena/trim settings reduce retained native allocations. The 4 GiB service limit reserves capacity for the bridge, workers and OS. It is a last-resort containment, not a substitute for fixing workload growth. Monitor `MemoryCurrent`, `NRestarts`, kernel OOM messages and public health after installation. Rollback removes/restores this drop-in and reloads units, followed by a guarded restart; application rollback alone does not change it.

## Background Excel exports (opt in, after-shift rollout)

Base and premium Excel generation can run in `sync-exports.mjs`, separately from HTTP. This is the ninth packaged job (`exports: 1` in the manifest). The installer continues to accept the old seven/eight-job manifests. Do not merge/release a nine-job package until the separately installed validator supports it. Neither the installer nor systemd units update automatically from a PR.

The new UI submits `/api/exports`, polls a small status, then downloads a stream. `CRM_EXPORT_WORKER=1` enables this path. Without it the UI explicitly falls back to the existing Excel endpoint. With it, an unhealthy worker returns 503 instead of doing heavy work in HTTP. Existing GET export links also use the worker when enabled: they return XLSX on success, or 503 after 20 seconds; the new UI waits up to ten minutes. The existing workbook contents and premium calculation are reused. A read transaction gives each file a consistent database snapshot. Base rows stream into Excel, though source client JSON is currently loaded into the isolated worker; larger-than-tested databases require another memory benchmark before increasing limits.

The queue persists in additive `crm_export_jobs` and `crm_export_health` tables. Heartbeats do not modify `settings` or invalidate operator snapshots. Submission is idempotent by account/request key; one global claim runs at a time, with a 180-second lease and a 120-second process deadline. Three crashed attempts fail the job. Each attempt has its own artifact name, so an expired writer cannot replace a newer file. Submission, execution and download enforce account/role/department scope; account disablement also prevents download. Ready files expire after 24 hours. Queue limits: five active jobs per account, fifty active globally, one hundred retained jobs globally. Worker startup removes expired records/files and stale temporary files without following links; at least 512 MiB disk headroom is required before starting a file. Track export-directory space as part of service monitoring.

After operators finish, in the coordinated publication window:

1. Check current production SHA/state, the active deploy/call guard, backups and timer enablement. Reconcile this branch with latest `main`; require the complete `CRM build and release` workflow including exports HTTP, workbook parity and deployment tests. Do not use the Oktell lab or its native channel for these tests.
2. Follow the existing tooling-maintenance pause procedure and install the reviewed validator before releasing the nine-job package. Preserve its old checksum/copy. Keep all previously disabled integration timers disabled.
3. Install only `sm-crm-exports.service` and `.timer`. Configure an absolute directory outside releases/webroot, owned by `crmadmin` with mode 0700 (default: sibling `exports` next to `CRM_DATABASE_PATH`). Keep the directory on local storage. Add `CRM_EXPORT_DIRECTORY` to the worker and web environment if overriding the default. The service uses one CPU quota, `MemoryMax=1536M`, nice 10 and private temporary storage; keep the web service's existing 4 GiB cap. These are starting containment limits, not proof of capacity on the production VM.
4. Set a separate web-service drop-in `Environment=CRM_EXPORT_WORKER=1`; perform daemon-reload, then use the normal guarded deployment for the only CRM restart. Enable/start only the new exports timer after the matching runtime is installed. Verify heartbeat, queue progress and a synthetic/non-customer export with an authorized account. Check concurrent operator reads/saves, permissions, downloaded contents, worker RSS, disk space, WAL size and lock/error rate.
5. If generation fails, stop the exports timer and drain/cancel pending work before changing mode. Remove/restore the exports flag drop-in and apply it only with a guarded restart. Application rollback uses the standard installer command; old code ignores the additive tables/flag, and the timer skips a release without its script. Never revert customer data to roll back this feature.

This change does not complete bounded workspace bootstrap/cards/tasks, derived scoped summaries, or scoped SSE invalidations. Those remain separate migrations; do not remove the existing cross-section state until all consumers and role-specific parity tests have replacements.

The large synthetic stand also exposed a missing `client_phone_index(client_id)` index. The client update trigger deletes by this field; the initial `UPDATE clients SET phone=phone` previously scanned the growing phone table once per client while holding a write transaction. `initBaseStorage` now creates the additive lookup index before backfill. Existing client JSON, versions and phone normalization remain unchanged. First-time schema/index initialization is still a write operation: perform and verify it during the coordinated after-shift window, before enabling periodic load. Benchmark cold initialization separately from warmed operator requests; do not start periodic jobs against a partially initialized fresh fixture.


## Split operator workspace reads (opt-in pilot)

`CRM_SPLIT_READS=1` enables independent bootstrap, list, card and task requests for authenticated operators and department heads. Other roles and an unset/zero flag retain the existing full-snapshot behavior. The initial `/api/crm?part=bootstrap` contains only the authenticated employee and settings. The UI starts page, scoped context and task requests independently. Cards use `part=card&type=client|order&id=...`, with object authorization and full editable fields; list/context projections must never be used to save a card. The shared incoming queue, hidden phone/payment fields, versions, order leases and existing financial calculations remain enforced.

List selectors run over SQL-scoped metadata, then hydrate at most 50 page orders. Client pages carry their own statistics and work/retention labels, so they can render before context. The context still contains the employee/department's working set for existing counters, team and finance consumers. Premium period membership still reads narrow global redeemed-order metadata to preserve cross-department external-ID rules. These are explicit remaining read-model migrations, not constant-time queries at arbitrary department size. The scoped SSE/cache follow-up below replaces global refreshes for these two pilot roles. This pilot does not add a process, timer or packaged job.

Split reads do not run global deadline/reminder reconciliation inside HTTP. Require the already-reviewed maintenance worker and check its heartbeat. Missing/stale health appears as a task warning; lists and cards remain readable and writes retain their synchronous rules. Investigate/recover the worker, or disable the pilot in an approved idle window; do not hide a worker failure by silently doing a global calculation in the new read path. The flag-off path retains its prior legacy maintenance fallback.

After the shift, together with the preceding maintenance/export rollout:

1. Recheck the latest `main`, successful complete PR CI and synthetic stand evidence. Merge only the selected combined PR; it includes the preceding export/phone-index work. Do not merge an older parallel draft as a second rollout. Keep the nine-job installer requirements above.
2. Record production state/current, backups, active calls and existing unit/timer settings. Use MIRAN/VM100 only; no native-channel or VM105 changes. Additive `idx_clients_owner` and `idx_orders_status` are created on the first scoped read. Index construction takes a SQLite write lock: initialize/check in this idle window, not while operators work. Do not delete or rewrite customer JSON to migrate or roll back.
3. Set a separate reviewed web-service drop-in with `Environment=CRM_SPLIT_READS=1` and keep `CRM_MAINTENANCE_WORKER=1`. Use daemon-reload and the normal guarded release installation for the restart. Do not manually switch `current`; preserve disabled integration timers. Existing web/worker limits remain the starting limits; measure actual VM CPU/RSS and WAL before expanding the pilot.
4. Verify the installed release SHA, public HTML/JS and bootstrap flag. In two authorized accounts check page 1/2, search, off-page card opening, permissions, lease contention/release, stale-version rejection, saved comments, unsaved form preservation, tasks, shared incoming and finance totals. Check both a slow and failed task/context request: the page and card must remain usable, with an explicit error/retry for the failed section. Run no real calls or external writes as a performance test.
5. For feature rollback, restore/remove the split-read drop-in and apply through an approved guarded restart. For release rollback use the installer and an exact retained history entry; old code ignores the additive indexes and flag. Do not restore a database backup over current operator work. Record real production timings separately from the Windows synthetic benchmark.


## Scoped workspace cache and notifications (same opt-in pilot)

With `CRM_SPLIT_READS=1`, operator/head list, context and task responses use a per-process LRU cache: at most 256 responses / 32 MiB of retained bodies, five-second maximum age. Keys include the authenticated employee and their rights, normalized query, encoding, source revision and a five-second time bucket. Requests still authenticate before cache lookup. Concurrent identical misses share one calculation; failed calculations are retried, and a result whose source changed during calculation is not retained. Revision-based ETags return 304 before constructing entity lists. Headers expose `X-CRM-Source-Revision`, `X-CRM-Computed-At` (200 responses) and `X-CRM-Schema-Version`; they contain no entity identifiers. A cold/evicted entry rebuilds the bounded employee/department read, not the legacy global snapshot. This is a short-lived response cache, **not** the planned persistent summary/financial worker.

Additive `crm_workspace_clock` counters and `crm_workspace_*` SQLite triggers record changes atomically with writes/imports, including old/new ownership, department heads, shared incoming, personal tasks, redemption work and phone-derived client work. The table grows with employee scopes, not with an event journal. `incoming_client_scope` indexes trigger lookups. Unknown/business settings and employee/access changes invalidate broadly; polling-only health timestamps use the existing tested classification. Redeemed-order changes conservatively invalidate workspace/card financial dependencies globally because premium membership can cross departments. Further narrowing requires financial parity tests; do not remove this dependency to improve a benchmark.

The browser requests `/api/crm/changes?scope=workspace`; the response has opaque workspace/task/card revision tokens. Foreign-scope writes no longer reload the operator's workspace. Events received during saves are queued; the 30-second visible/online fallback remains. An open card is checked independently and displays a stale-data notice without replacing unsaved form fields; a lost card permission removes its data. Role/department/base-access changes require a fresh bootstrap. Existing optimistic version checks still reject conflicting saves. Server cache expiry is at most five seconds, but this does **not** promise every time-only UI summary is repainted in five seconds: the fallback is still 30 seconds. Persistent ready summaries and their tighter freshness contract remain a later stage.

Initialize the new table/index/triggers only in the approved after-shift window; creation takes a SQLite write lock. No new service, timer, environment flag or job count is introduced. The existing web budget includes the 32 MiB retained cache; allow additional room for in-flight responses and monitor actual peak RSS. Older runtimes can coexist with the additive triggers and ignore the counters; keep them on rollback. After installation verify own/foreign changes, transfers, shared incoming, dirty-form conflicts, reconnect, revoked access and a time-boundary refresh. Production capacity and latency must be measured separately from the synthetic Windows tests.


## Persistent workspace and financial projections (after-shift opt-in)

`CRM_SUMMARIES_WORKER=1` enables persistent prepared reads. Keep `CRM_SPLIT_READS=1` for operator/head workspaces. With the summaries flag off, the previous split/cache path is retained. This stage introduces **one tenth packaged job**, `scripts/sync-summaries.mjs`, and a long-lived `sm-crm-summaries.service`; there is no summaries timer. The daemon ticks about once a second; `--once` is for synthetic tests/initial preparation. It does not call external integrations, sign payroll, pay money or change customer source rows. Source schemas/indexes are initialized additively and require an idle installation window.

The worker uses a dedicated SQLite read transaction for a consistent source snapshot and a separate short write transaction to publish ready results. It prepares financial periods with the existing money/lifecycle functions and an indexed stage projection, then prepares active employee/department context and compact workspace counts. Financial open/frozen/paid semantics and external-ID membership remain unchanged. HTTP financial reads select the prepared period(s); page/card reads fetch only their relevant indexed stage rows. Authoritative financial POST/CAS and cash/debt mutations remain synchronous and still validate current source data.

`crm_read_models`, `crm_model_source`, `crm_model_demand`, `crm_model_worker`, the publication fence and `crm_financial_stages` are derived data, outside the release package. Metadata records schemaVersion/sourceRevision/computedAt/expiry and a separate access revision. A worker lease prevents concurrent publishers; the atomic publication fence covers both metadata and stage-row deltas. Ownership/manager/department/account/access changes make incompatible retained projections unavailable. Missing/damaged/unauthorized projections return pending/error (context/financial GET:503), not a fabricated zero or a global HTTP recomputation. Compatible stale results remain visible with a warning; signing/paying/reopening from stale financial UI is disabled, and server-side mutation validation remains authoritative.

Workspace summaries refresh on the scoped SSE signal for meaningful prepared-state changes (status, schema/source revision or summary data); unchanged publication timestamps do not trigger another read. Visible online tabs retain a thirty-second fallback and refresh on focus, online, visibility recovery and stream reconnection. A signal received during an in-flight summary request queues another read instead of being lost. Ready-publication changes refresh stale context; meaningful time-only summary/list-membership changes refresh the affected page without reloading large context for unchanged publication metadata. Cache keys include financial readiness, and existing TTL/expiry checks remain unchanged. Cold lists/cards and synchronous saves remain available while summary preparation is pending, with explicit financial readiness metadata. Time-sensitive filters and ownership maintenance must be measured separately: a five-second maintenance schedule plus notifications is not automatically a universal five-second freshness guarantee.

The worker retains bounded scoped context state (128 MiB serialized /128 active scopes), reuses it while its scoped source/access/Moscow-day key is unchanged, and refreshes small summaries independently. Active demand expires after one hour. A Moscow day change, including a month boundary, rebuilds retention-dependent context as described below. It does not retain unbounded per-request filters. Provisional service containment: one CPU quota, 768 MiB MemoryMax,512 MiB V8 heap and nice10. Together with web4GiB and export1.5GiB on the historical8GiB VM this leaves1.75GiB for OS/bridge/maintenance; this arithmetic is not a measured production peak. Validate simultaneous RSS/CPU/WAL on the actual VM before treating these as capacity guarantees. Windows synthetic runs do not enforce Linux cgroups/CPU quota.

The enriched-context cache uses the scoped input revision (the existing tasks clock), access revision and Moscow day. A foreign redeemed-order financial broadcast revalidates stages and retention using fresh sales without rebuilding every employee's full context. Unchanged large bodies receive only a revision/expiry update; locally changed inputs, access, global business settings and day changes still rebuild. A current ready context revision proves this revalidation even when its embedded financial metadata was not rewritten. Active demand is checked with a read before renewal so routine GETs do not acquire SQLite's writer lock merely for a no-op UPSERT.

Order lists read only clients referenced by their scoped orders; the client list and full context retain their complete scope. Hydration of the selected 50 rows and card authorization use targeted current-rights checks instead of expanding the whole department again. Additive covering indexes for manager/id and client_id/id avoid fetching large order JSON merely to resolve membership. Initialize these indexes in the same idle schema-preparation window and retain them on rollback.

Coordinated rollout, only after operators finish and the user explicitly opens the window:

1. Reconcile the candidate with current main and require complete exact-head CI, synthetic calculations, HTTP/browser/failure tests and the mixed workload report. This is still one combined PR; do not merge predecessor drafts as additional releases.
2. Record current release/installer/units/timer enablement and take the normal consistent protected backup. Respect the call guard and pause ordinary operator writes; the guard alone does not protect those writes. Use MIRAN/VM100, not the Proxmox host or Oktell lab.
3. Install the reviewed validator supporting exact7/8/9/10-job packages before releasing a ten-job package. Installer and units are not updated by the application package. Preserve root-only backups. Install only the new summary service; leave previously disabled integration timers unchanged.
4. Initialize and verify additive schemas/indexes while idle. Configure the summaries flag for the web runtime in a separate reviewed drop-in; the service declares its own flag. Install through the normal guarded GitHub release, with no server npm/build/manual current switch.
5. Explicitly enable/start the new service when its supported runtime is present. Verify ready summaries/finance, heartbeat, bounded memory/WAL and failure recovery before returning operators. The installer only try-restarts an already active summary service after web health passes; it does not start stopped/disabled services automatically.
6. Verify exact installed SHA, public HTML/JavaScript and changed scenarios: own/foreign updates, transfers, revoked access, pending/stale/recovery, financial totals and historical frozen rows, source-version conflicts, time boundaries, dirty forms, two-user refresh and exports during reads. No real calls or external financial writes as a performance test.

Rollback uses the existing guarded feature/release procedure. Restore web flags/drop-ins separately; keep compatible additive tables/triggers and never replace current operator data with the synthetic database or an old backup. On rollback to a package without the summary job, the service condition skips it; returning later to a supported package requires explicit service start. Resume deployment only under the existing approved procedure. Check whether a summary worker is still running before disabling prepared reads or switching packages, and record its actual state rather than inferring installation from CI.

## Skorozvon immediate event intake and independent LV worker

This candidate adds two jobs (`sync-sk-events.mjs`, `sync-lv-incoming.mjs`), bringing the combined package to **twelve**. The manifest declares `skEvents:1` and `lvIncoming:1`; the validator accepts the exact job set described by those optional markers and the previous maintenance/export/summary markers, including retained legacy packages. The installer only try-restarts an already active SK event service after web health succeeds. It never enables a disabled integration.

The official [Skorozvon API contract](https://app.skorozvon.ru/static/skorozvon/docs/SkorozvonAPI.pdf), reviewed 12 November 2026, documents immediate `call_result` webhook delivery, repeated `Idempotency-Key`, configurable Authorization, REST10 requests/second and one simultaneous report per account/path. This implementation keeps the sixty-second reconciliation timer and its24-hour overlap; an authenticated durable event queue removes that timer wait from the ordinary intake path. The event daemon and LV importer are separate processes, so neither LV nor a slow reconciliation report owns the event consumer. See `docs/sk-order-import.md` for limits and retry behavior.

After-shift installation requires an explicit user deployment window and these additional steps:

1. Before installing a twelve-job release, back up and replace the installer with the reviewed validator. Record existing SK and LV import settings and timer enablement without copying secrets or customer rows into the report. Pause new webhook delivery during migration; no new webhook exists until explicitly configured.
2. Install `sm-crm-sk-events.service`, `sm-crm-lv-incoming.service` and `sm-crm-lv-incoming.timer` separately; run daemon-reload. Keep the existing SK timer at60s. Enable the new LV timer only when the old shared SK timer was enabled **and** the LV import setting was enabled; otherwise preserve the disabled state. The new source no longer runs LV in the SK job, so do not skip this migration for an active LV importer.
3. Generate a new32-byte random secret using an approved secret mechanism, store its hex value as `CRM_SK_WEBHOOK_KEY` in the protected environment file and the provider Authorization setting. Do not print it, put it in a URL, commit it, or reuse a browser/API credential. The normal guarded release restart loads it into the web process. An absent/short secret makes this POST endpoint reject requests. Other browser routes retain their existing authentication.
4. Initialize the additive `sk_order_events` and `sk_api_control` tables/indexes during the idle window. Start the new SK event daemon only if the SK import is already enabled and the supported package is installed. It needs no browser credentials and never sends calls or modifies provider contacts. Provisional containment is256MiB V8/384MiB service memory and50% of one CPU; this is a limit, not measured server capacity. Recheck the sum of web/export/summary/event limits against actual VM resources.
5. Configure only the provider's **call_result** event to `https://crm.smanalytics.ru/api/sk-order-events`, JSON, with `Authorization: Bearer <new secret>`. Preserve provider `Idempotency-Key`. Do not configure `form_response` as a substitute. If provider header configuration requires support, leave the existing minute reconciliation active and report the immediate path as not enabled until it is configured and verified.
6. Verify an authorized scenario separately: provider result timestamp → webhook receipt → durable queue → source commit → visible order in an already open permitted browser. No synthetic customer order or actual phone call is authorized merely by deploying. Aggregate queue checks: pending count, oldest `received_at`, retry/lease expiry, last completed age; never dump comments or payloads. The `sk_order_event_health` table holds event-consumer results independently of settings/`sk-order-health`, so a fast event cannot advance the reconciliation watermark or invalidate every operator's workspace merely by updating health. The original report health and approvals remain available.

The dedicated event queue accepts at most10000 pending calls. A full queue or disabled import returns503 for retry; a duplicate already recorded call returns200. HTTP200 acknowledges durable receipt, not completed CRM creation. Business-conflict pending transfers preserve existing review rules. Finished queue rows age out after24 hours; transfer deduplication remains. Shared paced starts cover event intake, SK reconciliation and activity; other existing SK integrations still have their own pacing, so verify account-wide429 rates after enabling.

For rollback, disable new webhook delivery and stop only the new event service first; keep its queue for recovery. On a rollback to the old shared SK/LV job, stop the new LV timer to avoid duplicate pollers and restore the recorded old timer state; never enable an integration that was disabled before the window. Keep additive queue/control tables and the installer supporting old manifests. Resume event delivery/consumer only after returning to a compatible release. A retained provider event can be redelivered safely; do not delete an unprocessed queue or restore an old database over operator writes.

Background package dependencies are now traced separately: ExcelJS and its actual dependency closure are copied with Next's bundled file tracer, not the checkout's full `node_modules`. Import probes run from a temporary directory outside the repository with `CRM_DATABASE_PATH` and `NODE_PATH` unset, so an ancestor checkout cannot hide missing runtime dependencies. This smoke check is required for every packaged job; Linux CI remains authoritative for installer/systemd behavior.

The installer moves bundled jobs to `release/scripts` while the web runtime and its dependencies stay under `release/.next/standalone`. It therefore creates `release/node_modules -> .next/standalone/node_modules` itself, with that exact relative internal target. This alias is not accepted from an archive: extraction still rejects archive links and unsafe paths. No dependency files are duplicated. The isolated package smoke reproduces this installed layout, imports every job from `scripts`, and generates an actual XLSX through the alias. Testing only the archive's original `jobs` directory beside `node_modules` does not verify the installed layout.

## Optional isolation of legacy snapshots

`CRM_LEGACY_SNAPSHOT_ORIGIN=http://127.0.0.1:3101` together with `CRM_RUNTIME=miran` on the main web process forwards only authenticated compact snapshot and initial bootstrap GETs for admin, logistics, redemption and courier roles to a second process. Operator/head split reads, saves, SSE and other endpoints stay on the main web. The second process uses the same installed standalone runtime and database; it is CPU isolation, **not a read-only database**. Existing GET schema/maintenance behavior remains. Its HTTP boundary permits only the compact snapshot/initial bootstrap GETs and `/api/crm-worker-health`; mutation and integration endpoints are rejected before their handlers. It repeats authentication and current-role checks, including a role change during forwarding.

Install `scripts/systemd/sm-crm-legacy-snapshots.service` separately only in the agreed deployment window. Its actual entry is `/srv/crm/current/.next/standalone/server.js`, loopback port3101, with `CRM_LEGACY_SNAPSHOT_WORKER=1`. Keep `CRM_ORIGIN` public. The unit explicitly overrides any shared PORT/HOSTNAME from the environment file and restricts networking to localhost. Do not route public nginx traffic directly to this port. No extra bundled job or source checkout is required; the twelve-job set remains unchanged. A `legacySnapshots:1` manifest marker identifies compatible releases.

Before enabling the main proxy flag, install a compatible package, explicitly start the worker, check its loopback health and verify real authenticated full/304/delta responses and masks for each permitted role. Then load the main web flag through the normal guarded restart while operator writes are paused. The installer restarts only an already active snapshot worker after successful web health, checks worker health with bounded attempts, and fails the switch on an unhealthy worker. On rollback to a release without the marker it stops the snapshot worker; old web code ignores the optional proxy flag. Returning to a compatible release requires an explicit worker start. Never enable stopped services implicitly.

The proxy streams bytes without building another snapshot. It requests identity encoding upstream and removes stale encoding/length headers; Next.js handles HTTP compression of the raw stream, with no full-body parsing on the main process. Route handlers must not precompress bodies: current Next.js strips their Content-Encoding header. Initial requests share the existing single-flight reader and bounded timeout. Compact responses omit raw `baseImport` and `legacyLv.sourceItems` audit copies; database records, working baskets, import references and financial fields remain intact. Invalid configuration, timeout or worker failure returns503 to these legacy snapshots without rerunning the heavy work on the operator process. Cancellation is propagated. The previous displayed data/dirty form remains subject to the existing UI error/retry behavior; other-role POST response construction still runs on the main web and must be measured separately.

Provisional worker containment is768MiB V8 heap,1GiB MemoryMax and CPUWeight50. This adds to existing service limits: web4GiB + export1.5GiB + summaries0.75GiB + SK-events0.375GiB + snapshots1GiB =7.625GiB, leaving insufficient worst-case headroom on the observed7.76GiB VM for OS/bridge/maintenance. Do not enable it based on nominal free RAM alone. Measure simultaneous peaks and Linux throttling first; if retaining all these limits, plan at least12GiB guest RAM in the approved window, after checking host headroom and the guest's supported memory-change procedure. No VM memory change or server-side capacity validation has been performed by this change.

### Prepared context access checks

Prepared context and summary rows retain their scope's durable workspace revision
when published inside the existing global access fence. Reads compare this revision
in the same SQL snapshot as the payload and current rights. Unrelated access changes
can therefore keep an unchanged workspace available; ownership, staff/account,
shared-incoming and global clock changes still invalidate affected scopes. Finance
keeps its global access fence. Missing or affected contexts still return503 until
the worker publishes; this change does not hide worker failures or bypass access.

The additive `crm_read_models.scope_revision` column defaults to an empty value;
existing rows keep the old strict behavior until republished. Previous runtimes
ignore the column, so a code rollback requires no database rollback. No new job,
environment variable or root installer update is needed.

### PBX recording upload limit

The Next.js proxy request buffer is capped at 45 MiB to match the existing PBX
recording endpoint and nginx location. Its default 10 MiB buffer truncated valid
base64 recordings before the authenticated handler. Endpoint-specific limits,
PBX authentication and snapshot-worker route isolation remain enforced. The
telephony HTTP test uploads an 8 MiB WAV (over 10 MiB as JSON/base64), verifies stored
bytes and replay protection. Existing PBX spool files must remain until acknowledged.

### Provider-compatible SK delivery

The receiver accepts both single call_result objects and batches, with HTTP200 after durable intake of the complete selected batch. The existing nginx20MiB body limit is also enforced in the authenticated handler. No new service, schema, installer or timer is required. Keep the exact webhook location forwarding Authorization; do not remove authentication from other routes. Final result_id is read from call_result; unused documented event types are acknowledged without importing. Test batch retries, atomic capacity failure and write rollback before publishing. Provider credentials still need configuration; deploying this change does not enable the subscription.

## Order processing timers: Monday–Friday

From 13 November 2026 (Moscow calendar), order processing budgets exclude Saturdays
and Sundays, counting all 24 hours on each weekday. Draft, first/repeated/final
confirmation, operator rework, courier confirmation/operator budgets and redemption
operator-return timers use the shared calendar. Customer retention/trial periods,
explicit appointments, financial periods, transport/network timeouts and CDEK
storage dates are unchanged. Redemption deadlines remain capped by CDEK storage.

Existing active saved deadlines are upgraded once with optimistic version checks
before expiry processing. Only the portion on/after the policy date is converted;
earlier elapsed time is not refunded, and completed/cancelled orders are untouched.
The additive `timerCalendar` marker prevents a second extension. The installer’s
normal consistent database backup precedes activation. Verify maintenance, a Friday
budget ending on Monday, and storage-capped redemption work without changing a real
order merely for a test. Application rollback does not revert stored deadlines.


Urgent courier-at-door claim/decision deadlines use real elapsed minutes, including
weekends. Active older door deadlines are corrected once without restarting their
original clock; the additive door `clock=elapsed-v1` marker prevents repeat changes.
A timeout still only escalates the request and never decides the refusal automatically.
Order refusal handoffs retain an additive `refusalHandoffAt` independently of the
confirmation timer. Clarification returns do not consume another refusal attempt;
extra confirmation and delivery edits cannot reset the prior refusal handoff.

Admin client/order cards load individually through the authenticated card endpoint,
while the admin workspace keeps its existing snapshot path. This includes free
incoming clients absent from the working-client list. Reads use the existing scoped
client state without reconciliation; they do not claim clients or change orders.
Other roles retain their existing card access checks. No migration or new worker.

## CDEK receipt calendar cutoff

Newly accepted order remittances retain `receivedAt` alongside the provider's
original `paymentDate`. Payroll membership uses the Moscow calendar day of that
acceptance: evidence accepted after a period cutoff belongs to the following
period, even while the previous sheet remains open for signing/payment. It stays
in «Оплачен» until that following period becomes active. Replays retain the first
accepted receipt and cannot move it between periods. The partner cash report uses
the same payroll membership, while showing the original registry date.

Existing receipts without `receivedAt` and frozen/paid payroll snapshots retain
their allocation; no historical data migration is performed. The normal installer
backup and release verification apply; no new service or configuration is needed.

## Administrator and department-head employee sessions

Department heads may enter only current operators in their own non-empty department. This scope is checked again on every request and atomically when switching; transfers or role/department changes revoke the effective access while return remains available. The entry button uses the same scope rule, and the banner returns a head to their own head workspace. Administrators with a valid personal session can enter an enabled, non-test employee account from the top-right button in the employee card. A session-bound `auth_impersonations` row selects the effective employee; it never deletes/replaces/extends the administrator's or employee's existing login sessions. Returning removes only that row. The original administrator must remain enabled and retain permission to enter the selected employee; the target's current enabled account and rights are checked on every request. A disabled/deleted target fails closed while the original session can still return through the persistent banner. Nested switches are rejected. Unsaved forms should be finished before switching; the browser reloads the workspace.

Phone providers are not mounted in this mode. Legacy telephony, native Oktell connection/call/result APIs, operator-status control and native delivery control reject the impersonating session server-side. The real employee's sessions and phone remain unchanged. Only an administrator's own unfinished call blocks entering this mode; no call is disconnected by switching. Use synthetic phone bridges for tests, never real calls.

`auth_impersonation_audit` records entry, return/logout and mutating authenticated API requests with the initiating administrator/head (in the existing admin_id column), effective employee, operation/entity and response status. It does not store request bodies, passwords or session tokens. An attempted request is recorded before executing its handler; a missing status means its completion was not confirmed. These additive auth tables require no phone service or installer changes. The feature requires a compatible web runtime; before a manual rollback to a pre-feature runtime, end employee modes using the current compatible runtime; older runtimes do not implement this mode. The standard release tests exercise independent employee sessions, phone isolation, effective data rights, revocation, auditing and recovery.

## SK callbacks and current project membership

Calls without a source project now check project membership before importing. A
positive project-scoped API row must match the original lead ID and phone, or the
same normalized phone and full name for a duplicate SK card. The original call,
lead ID and source project remain unchanged; additive membership evidence is saved
on the transfer. Confirmed callbacks skip the no-project review and order marker.
Ownership, active-order, sender-role, blocked-account and protected-sheet checks
remain in force.

Project scans use the existing paced SK workers, three contact pages per attempt,
with a durable private settings cursor. They resume after retries/restarts; incomplete
or failed responses never permit an import. Large projects can delay acceptance.
Mutable provider pagination can miss members, so an unsuccessful scan is only a
lack of confirmation, never proof that a contact is absent. Existing unresolved
no-project transfers encountered by reconciliation are also checked. No new timer,
service, external writes or manual database migration is required.

## Pickup point before operator handoff

Draft and operator-rework CDEK pickup orders require a selected recipient PVZ before handoff. Operators select an active point from a scoped server lookup; the server verifies its lookup ID, expiry and saved address/items before saving. Logistics receive the same point prefilled for calculation and may change it. Address or parcel-item changes invalidate the earlier selection. Existing confirmed/sent orders are not moved or edited by rollout. The additive JSON selection needs no schema migration; rollback leaves it stored but older code ignores the new handoff requirement. Search filters the loaded point list locally and retains COD restrictions and the selected point.

## CDEK verified returns

The existing `sync-cdek-shipments` job checks orders in Confirm return and verifies saved redemption return waybills (50 oldest unchecked entries per pass, four concurrent checks). If no number is entered, it discovers the unique return_order linked to the original shipment, verifies it through the same bidirectional API check, and atomically saves the number and return status. No linked waybill leaves the order pending; multiple candidates require manual selection. A saved return remains in the confirmation queue, grey and labelled as awaiting CDEK, until the original order's top-level `related_entities.return_order` and the return shipment's `related_entities.direct_order` agree on both UUIDs and CDEK numbers and the return entity has `is_return=true`. `has_reverse_order` is not evidence for these returns.

Successful verification atomically marks the redemption entry verified, changes the CRM order to `returned`, and writes an audit event with version/source guards. It does not receive stock, clear payment history, or mark physical receipt. Existing saved return waybills, including previously manually verified entries, pass through the same API check. A mismatch or outage remains visible with an error and retries automatically; redemption staff can correct the waybill with a required comment. The old `verify_return` action no longer bypasses verification. CDEK status synchronization cannot change a verified return back to a delivery/payment stage.

Existing operational return visibility applies: operator/head/admin lists hide returned orders; logistics retains the order until physical warehouse receipt and for 48 hours afterwards. Imported CDEK orders with verified return metadata can use the existing guarded legacy warehouse receipt, with catalog matching and exactly-once stock movements. No separate service, root installer change or new timer is required.

### Automatic warehouse receipts for linked CDEK returns

The existing shipment sync also checks up to 25 oldest unchecked returned orders per pass (three concurrent requests; at least 30 minutes between checks). It requires the original and return waybill's bidirectional relationship and the return's latest non-deleted status DELIVERED. It atomically sets warehouseReturnedAt and cdekReturnReceipt, releases native reservations or uses the existing exactly-once legacy-return stock movement IDs. Trial imports are excluded. Cash, premium and order items stay unchanged. Errors remain in cdek-receipt-check-<orderId> for retry.

Pending or disputed receipts remain in logistics lists until a logistic confirms reconciliation; the 48-hour archive starts at confirmation. Admin and logistics receive the shared red reconciliation list and task with Excel export. A supplemental private settings registry can contain already received historical returns without creating orders or repeating stock movements. Its seed data is operational data and must never be committed. Reconciliation uses order versions or registry revision and does not adjust stock on discrepancies. No new service or schema migration is needed.

### Carrier-side CRM recording

The browser audiohook can omit the remote feed even when the same call's carrier
feed contains audio. `crm-call-answered` starts another MixMonitor on the
answered carrier channel, with separate client/read and staff/write WAV files.
The browser recording remains a fallback for older calls and echo tests. The
carrier hangup handler closes its recorder before writing a `-line.ready` marker;
the uploader waits for that marker, validates mono PCM16/8kHz and uses the carrier
mix plus its client feed for analysis. Failed uploads retain all files;
acknowledgement removes spool files. Private diagnostic captures outside the
spool are unaffected.

Install the verified `scripts/pbx/crm-call.py` and
`scripts/pbx/crm-browser-dialplan.conf` separately on VM101; a CRM runtime release
does not install PBX files. Back up both files, check previous hashes, install the
compatible uploader first, then the dialplan, and reload only the dialplan without
restarting Asterisk or hanging up calls. Verify the loaded subroutine and compare
carrier/client/staff plus CRM audio on an authorized test before claiming both
voices are confirmed. Incoming delivery replacement contexts are unchanged.

## CRMCalls pilot module

The administrator-only CRMCalls sidebar owns its connection, projects, per-project
base/sheet schedules, workday preview and import journal. Credentials live only in
the private settings row crmcalls-connection; responses mask the key. The existing
single-instance sync-base job runs CRMCalls in a separate error boundary. No new
service, root installer or dependency is required. Deployment alone enables no
exports: an administrator must connect an API key and enable each schedule.

Both providers use distributionCandidates and dailyDistributionCount: free,
nonarchived clients outside protected sheets, no active orders (refused is cancelled),
two working days after release, oldest distributedAt first, floor(eligible/cycleDays).
Each weekday at Moscow sendTime CRMCalls snapshots only that day's portion; new
clients enter future portions automatically. A durable crmcalls_days marker prevents
repeated daily scheduling even after resaving or restarting. The verified import
updates the same client distributedAt field as SK, using the next workday for an
automatic delivery. Missed dates are not multiplied into a catch-up flood.

An enabled CRMCalls sheet cannot also be enabled for SK: enabling CRMCalls rejects
an existing SK schedule; subsequent SK queue attempts for that sheet are blocked
(and its automatic worker skips that sheet). In-flight cross-provider guards remain.
Legacy snapshot schedules need explicit resaving before the new planner runs.
Sent contacts in the same CRMCalls project remain excluded: its documented update
API does not restart attempts for existing members. This is a provider limitation,
not a reset implemented by CRM. The forecast is indicative and uses today's count.

The published provider guide only describes call.result_saved webhooks and reading
call history. It does not document an answer event or a result-write command for an
external CRM. No live screen-pop/result-write controls are exposed or simulated;
these require a supported provider contract before implementation. Existing CRM
order creation, ownership and retention stay unchanged.

Imports use stable CRM external_id, update/error deduplication and explicit
full_name, phones, city and address. Empty values cannot clear existing provider
fields; mismatches remain pending verification. Batches contain at most 1000
contacts with at least 30 seconds between submissions. Final success requires
completed import counts, project addition counts and per-contact field checks.
Transport ambiguity never retries POST; the administrator can attach a known
provider import ID for read-only reconciliation in this same section. 429 retries
later; definite input/auth rejection is recorded without automatic resubmission.

All metadata uses settings keys prefixed crmcalls-, crmcalls_items and
crmcalls_batches and crmcalls_days. Verified exports update only the shared
client distributedAt; ownership, orders, finances and SK-specific IDs are untouched. Additive crmcalls_owner_guard and (when SK storage exists)
crmcalls_sk_guard/crmcalls_claim_guard prevent simultaneous claiming during
external submissions; crmcalls_active_sheet prevents two enabled projects using
the same sheet. Future module removal must stop new exports, reconcile in-flight
imports, back up the private module records, remove the worker call, sidebar and
API, then remove only these named tables/triggers/index and settings keys. Never
delete CRM clients/orders or remote CRMCalls contacts as part of that removal.
Older application releases ignore the additive module tables; pause pilot schedules
and reconcile in-flight batches before a manual rollback to a pre-module release.

## CRMCalls incoming cards

The separately enabled authenticated `/api/crmcalls-incoming` webhook creates empty draft cards from the configured result and exact operator mapping. See [configuration and delivery contract](crmcalls-incoming.md). The additive `crmcalls_incoming` ledger persists before HTTP200; the existing bundled `sync-base` retries pending receipts in its own error boundary. Deployment alone does not enable reception or configure provider actions. Keep the ledger and number allocations across rollback. No new service or environment secret is required; the receiver stores only a hash of its separately generated secret.


## Delegated SK transfer approval
Artem (employee E-74ee9a8f-99d while department_head) can review all pending SK transfers, including phone, ownership and active-order reasons, and approve or reject them. Decisions use the same guarded import and audit path as the administrator. Other heads and operators remain scoped and read-only with reasons and phones withheld. No general admin, finance or telephony permissions are added. No database migration or separate worker installation is required.

### Administrator client merge

The administrator can open «Найти дубль» from global/base search, select 2–10 cards, compare them, explicitly select the retained owner's card and main phone, and confirm. Search and preview never merge automatically. The chosen card keeps its original ownership dates; other phones become linked numbers. Order managers and financial records are unchanged. Existing call restrictions and paid-order archive rules continue to apply.

`client_merge_audit` stores the original clients, orders and affected relational rows atomically before merging. Import snapshots remain immutable. The merge is version-bound and rolls back on concurrent changes, active calls, unfinished external uploads or conflicting relational keys. Unknown client-reference tables fail closed. The feature neither calls customers nor removes contacts from external dialler projects.

When enabling a CRMCalls schedule, a conflicting schedule for a project absent from
a complete provider project listing is disabled through the normal revision-guarded
save path. Pending items are skipped; history and shared distribution dates remain.
Provider errors, existing (including paused/finished) projects and unresolved imports
do not release the sheet. No remote contacts are deleted or automatically submitted.

## Department payroll rounding

Finance settings expose an admin-only per-department switch for rounding positive
payouts to the nearest 50 RUB. UDL (department 4) defaults to exact cents; other
departments retain rounding. The additive `premium-ledger.rounding` policy and
row `roundTo50` marker require no schema migration or new service. Policy saves
use the ledger revision/CAS and invalidate the existing financial read model.
Unsigned rows are recalculated when their rounding policy changes. Signed rows
remain fixed until reopened, and paid snapshots are never recalculated. Operator
next-period previews read the same department policy. Existing debt/negative
results keep exact cents. Verify admin save, operator/head write rejection,
stale revision, and signed/paid preservation before release.

## New operators during payroll approval

Open payrolls use the current employee list. Once the first department signs,
creating an operator adds a zero-volume row to the active snapshot if the
operator's department has a designated signer and is still unsigned. The row
uses the same initial pay inputs as an open period. The employee, payroll revision
and journal entry are saved together. A concurrent signature or roster change
requires a refresh and retry. Orders, existing rows and signatures stay intact.
Operators hired after their department signs enter the next open period.

## Official payroll amounts from PDF

Admins can upload salary-list PDFs from the payment calculation toolbar. Text-based salary lists are parsed locally in the CRM runtime using pinned PDF.js; no external document service is used. The parser requires a document date, consecutive numbered rows and a matching total. Scans/unsupported layouts are rejected. Uploads are limited to 10 files, 900 KB combined in the UI, and 500 rows. Preview is read-only. Exact unique name/alias matches are suggested; every unmatched row requires manual selection or explicit exclusion. Confirmation replaces only `official` in the selected current-period drafts, preserving other adjustments. Signed departments and paid/non-current periods are blocked. A single guarded transaction checks staff, drafts and ledger, records before/after import audit and prevents repeated document hashes in the same period. Source PDFs are not stored. Excluded rows remain in the audit. The explicit “outside CRM” choice is remembered by normalized full name in premium-official-outside-crm; future previews place those rows at the bottom in grey with a restore-matching action. Confirmation saves both exclusions and restored names under the same race guard. A one-time skip does not persist an exclusion. Synthetic tests cover extraction through the standalone runtime, role checks, totals, concurrent changes and protected periods; customer documents never belong in Git.

## Operator dismissal with deferred client release

Deleting an operator now archives the employee (`dismissedAt`, `dismissedBy`), disables
the account and revokes sessions atomically. Cash balances and payroll records stay
available for settlement. Heads can only release clients; same-department transfer
is administrator-only. Clients with unfinished orders carry `dismissedOwner` and
are released by normal retention reconciliation once all orders are paid, refused
or returned. Existing PV/blacklist routing remains in force. No production employee
is dismissed by deployment itself.

Orders retain `premiumManager` on administrative transfer, so commission and the
existing head/operator rate links continue using the original financial recipient.
Paid/signed snapshots are not rewritten. Archived employees remain available to
payroll and are shown in gray. The fields are additive; there is no schema migration.
Older releases do not enforce this workflow: after the first dismissal, avoid rolling
back to an older release without reviewing deferred releases and financial attribution.

## Payroll signing against imported history

Signing reads the existing `premium-paid-history` registry and checks the current
membership against its paid order IDs. A populated source-backed registry can
satisfy the legacy-history prerequisite without changing the old global flag.
Previously paid ledger membership, remittance conflicts and missing calculations
remain blocking checks. The save transaction also guards the history snapshot.
No migration, signature backfill or automatic payment occurs on deployment.

Leader commission ignores links without an operator ID, so unassigned orders do
not contribute to every unresolved legacy link. Signed/paid snapshots remain
unchanged. Unsigned calculations refresh through the existing summary worker.
Any explicitly agreed current-period compensation uses the existing extra-bonus
adjustment; it is not carried into future periods.

### Prokofyev released-client history

Only operator E-51a2a15a-0a6 (including an administrator's existing impersonation session) has the read-only «Открепились» tab in «Мои клиенты». It shows immutable names, release times and reasons for ten rolling days; no phone/card/order actions are exposed. The authenticated GET endpoint derives the employee from the session, never request parameters. Distribution, retention and ownership rules are unchanged.

Base initialization adds operator_release_history and an ownership-change trigger. A one-time backfill takes recent saved release metadata and available release notices, without editing clients, orders or finances. Reassignment does not remove history. The additive history table has no operational client reference and survives merges and application rollback; expiry is a read filter, not client deletion. Automatic retention events now also retain the former owner and release reason. No separate worker is required.

## Own CMCalls projects (separate from external CRMCalls)

The administrator-only CMCalls tab creates local projects with an immutable M/J
base. Project cards are blue/pink, and dialing remains paused. The employee's
existing baseAccess is the routing prerequisite for future calling; this release
neither provisions phones nor starts calls.

Projects, memberships and idempotent load receipts use additive cmcalls_projects,
cmcalls_members and cmcalls_loads tables. Preview is read-only. An explicit portion
load or enabled workday schedule uses the shared distributionCandidates and
floor(eligible/cycleDays) rule. Membership and shared distributedAt are committed
atomically with client-version, ownership, active-order and in-flight export
guards. Same-project members are excluded. Queued memberships do not permanently
reserve a client from SK; shared oldest-first rotation changes after loading, not
a guaranteed cycle-length embargo. Before future dialing, eligibility must be
checked again. Source client fields remain in CRM without copies or renaming.

The existing bundled sync-base worker runs local loading in a separate error
boundary, Monday–Friday after the configured Moscow time, once per project/day.
It skips missed days and caps each portion by remaining project candidates. The
same base/sheet cannot have another active CMCalls schedule, and existing SK or
external CRMCalls schedules block local enabling/loading. This is a local check:
SK and external CRMCalls are unchanged and may later be enabled; CMCalls then
reports the conflict and skips that project. Other CMCalls projects continue,
and cmcalls-health exposes the failed project names in this tab. Loading is disabled by
default and requires administrator confirmation in the UI. No service or root
installer changes are required. Rollback stops new local loads; retain project
and membership tables and distribution dates. Client merging preserves CMCalls memberships through the existing audited
reference move; same-project membership collisions fail closed.

The optional employee.cmcallsAccess JSON boolean defaults to false and requires
administrator changes. It is desired access only, with no SIP provisioning or
automatic enabling. Existing Oktell connections remain stored and operational;
the old creation block is hidden in the employee form. No employee schema
migration is needed.

### CMCalls project controls before phone connection

Start currently rejects with the explicit not-connected reason and leaves the
project paused; no health/settings flag can bypass the missing real adapter.
There is no latent request that might start calls after a later installation.
Pause saves the desired paused state, independent of contact-loading schedules.
This release performs no remote operations and never hangs up a conversation.

Clear/delete require administrator confirmation and a revision-bound transaction.
Clear removes only local project memberships, leaving clients, orders and shared
distributedAt unchanged, and disables automatic loading until explicitly enabled
again in project settings. Delete
also disables that schedule and soft-deletes the project from active lists. The
project row, load receipts and action audit remain. cmcalls_actions stores the
actor, prior project and removed membership references with idempotent command
IDs. Physical clients/orders and external provider contacts are never deleted.
No Asterisk project registry or queue is claimed to exist until an adapter is
implemented and verified separately against the isolated new Asterisk instance.

### Isolated CMCalls dispatcher (VM106)

`/api/cmcalls-worker` is a separate machine endpoint, authenticated with a new
32+ character `CMCALLS_WORKER_TOKEN` and exact `CMCALLS_INSTANCE_ID` in the CRM
environment. Never use credentials from VM101. VM106 pulls the project manifest,
so creation/deletion is reflected without copying customer lists to Asterisk.
The CRM owns contacts and sends only one authorized attempt to the worker.

Install `scripts/cmcalls/{diagnostic.py,worker.py}` separately on verified VM106,
with the root-owned identity marker described in the diagnostic code. The worker
uses HTTPS to CRM and loopback AMI only. `worker.json` is root-only and contains
url, token, amiSecret and `trunkEnabled:false`. AMI user cmcalls needs read
call,user,system and write originate; do not grant command/config permissions.
Install the provided empty default/CMCalls dialplan only on VM106. Configure a
new private UDP transport named cmcalls-udp and include cmcalls-agents.conf and
cmcalls-trunk.conf; leave the trunk file empty. The worker generates dedicated
SIP profiles only for enabled, active CMCalls operators with explicit M or J.
Secrets remain in /var/lib/cmcalls/worker.sqlite, not in CRM/browser/log output.
This does not register operators' phones; phone/browser connection is a separate
step before a live test. No production endpoint/trunk/settings are reused.

`CMCALLS_DIAL_ENABLED=0` is mandatory at initial installation. Readiness also
requires a fresh 15-second heartbeat, a qualified cmcalls-trunk contact and a
registered operator endpoint. Project Start is rejected without readiness; there
is no stored latent start. Operators must explicitly renew Ready every <30s via
the authenticated cmcalls-agent endpoint; the existing admin-only rollout does
not yet expose the operator panel. No Ready operators means no calls.

Claims use exclusive client/operator locks, current shared eligibility, active
account, exact M/J and a final one-use revision check before dialing. The worker
persists before sending AMI Originate. Lost replies/restarts never redial; unknown
attempts keep their locks pending investigation. Events use a durable local
outbox and unique IDs. Pause stops new authorizations, not established calls.
Clear/delete refuse unresolved attempts; pause and resolve them first. Completed
calls leave the operator on break, requiring an explicit Ready action. A customer
answer is not human/robot detection. AMD, browser audio, recordings and result/order
UI are not implemented by this adapter and must not be claimed as operational.

Initial verification must show reachable=true, trunkReady=false, no new channels,
correct M/J manifests and Start rejected. Real calls require a later configured
trunk, registered test operator and an explicitly authorized test number. Rollback:
stop cmcalls-worker on VM106 and set CMCALLS_DIAL_ENABLED=0 in CRM; keep attempts,
local SQLite outbox and project history. Never use VM101 for installation/testing.

### CMCalls browser phone (VM106 only)

Enabled operators get a persistent headset panel, mounted outside section navigation.
A user gesture requests microphone permission and a new 45-second browser lease;
10-second heartbeats renew it. Parallel tabs are rejected. Only the authenticated,
enabled M/J operator can receive their own ephemeral SIP credential. Impersonation
is blocked. Credentials are no-store, in memory only, and rotated on reconnect.
The worker receives active browser leases via the authenticated machine manifest,
provisions WebRTC endpoints, and strips passwords from its project snapshot.
Expired/revoked accounts disappear on the next poll. Missing/failed heartbeats stop
browser readiness; calls still require all existing trunk and dispatch gates.

Install browser-install.py with pinned worker.py and extensions.conf on verified,
idle VM106 only. Back up first. It enables private HTTP/WebSocket8088 and DTLS-SRTP
ports30000–30199 with a static public ICE candidate. browser-host.nft is additive:
apply once, persist after cmcalls-lab.nft, never flush/reload unrelated host rules.
browser-nginx.conf belongs only in CRM's existing TLS vhost; it proxies the new
/cmcalls-phone/ws route to VM106, never the old PBX.
Only the matching HTTPS Origin is accepted. SIP digest authentication is mandatory.
No external browser-originated dial route exists; echo is a 15-second local audio
check, not a trunk/customer call. Existing VM101 and old phone routes are unchanged.
Networks blocking UDP may need a separately configured TURN relay; no unapproved
third-party TURN credentials/service are used. Test browser audio on operator networks
before enabling a trunk. No employees are enabled automatically by deployment.

Rollback: stop new CMCalls browser sessions, restore VM106 backup and remove only
its dedicated nginx location, NAT table and tagged browser firewall rules. Keep
CMCALLS_DIAL_ENABLED=0 and trunkEnabled=false until a separate live-call task.

Admin order rollback uses the existing versioned order mutation. It only offers stages found in order transition history and rejects shipment/payment/return markers, outstanding requests, and a live CDEK shipment record (including pending/unknown) atomically at write time. It records the reason, invalidates packing readiness, and restarts the selected stage's processing timer. The additive `draftRestartedUntil` keeps the original creation date while giving a returned draft a fresh deadline. Its legacy `draftHours` is null, so older runtimes safely suspend expiry rather than immediately cancelling the returned draft. No shipment cancellation or financial mutation is performed.

### Additional client phone
Administrators can add a normalized additional phone from the shared client card
(opened through search or an order). `addClientPhone` preserves the primary phone,
assignment and orders, checks the global phone index, and writes an audit event.
Version and duplicate checks are repeated in the atomic update; the existing unique
phone-index trigger protects concurrent changes. A conflict names the existing
card and directs the admin to compare it manually; no automatic merge occurs.

Manual blacklist transitions require a nonempty reason (up to 1000 characters)
through both client sheet changes and order review. The existing versioned writes
save it on the client and in history; order review also retains it on the order.
Leaving the blacklist clears the current client reason, not history. PV refusal
and return rules supply their order-based reason automatically. Existing records
without a reason display an explicit missing-reason label; imports are unchanged.

## Mobile CDEK phone history
See [phone history behavior and configuration](cdek-phone-history.md). Administrator-only read-only lookup; no schema migration. The bridge requires separate installation and private environment settings before enabling the CRM feature.

Logistic and chief-logistic staff can update the address in a client card. The client update endpoint accepts only address, structured address parts and city for these roles; name, phones, ownership, sheet and biography remain protected. The existing client version check and audit event apply. Existing order delivery addresses are not rewritten by editing the client card.
