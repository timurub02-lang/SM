# CMCalls lab diagnostic

`diagnostic.py` is a local Python 3 standard-library CLI for the **new isolated
CMCalls VM106 only**. It has no listener, credentials, operator provisioning,
configuration writes or call commands. It is not a project dispatcher and does
not enable the CRM Start button. `dialReady` and the dial/agents capabilities are
always false, including when Asterisk is healthy.

Commands:

```sh
python3 /usr/local/lib/cmcalls/diagnostic.py health
python3 /usr/local/lib/cmcalls/diagnostic.py probe UUID URL_SAFE_NONCE
```

Probe echoes a canonical UUID and an 8–128 character `[A-Za-z0-9_-]` nonce after
checking Asterisk. Repeating it only repeats a read; no receipt or state is saved.
Output is one JSON object, exit 0 for success and 1 for a structured failure.
Neither raw subprocess output nor stderr is returned. The only subprocesses are
fixed `/usr/sbin/asterisk -rx 'core show version'` and
`/usr/sbin/asterisk -rx 'core show channels count'`, each limited to five seconds
and 8192 stdout bytes. A timed-out/oversized subprocess is killed and reaped.

## Separate installation, never on VM101

After the reviewed main build is green, an administrator installs the verified
script separately on VM106. Normal CRM runtime deployment does not install it.
The VM may remain without a network adapter: use the existing Proxmox guest
execution channel to run the CLI. No SIP line, browser microphone, operator or
external telephone number is needed for this check.

Before installation, verify the selected VM is 106, its hostname is
`cmcalls-lab`, and its **guest** `/sys/class/dmi/id/product_uuid` matches the
hypervisor configuration. Create a new root-owned directory `/etc/cmcalls`
(mode 0700) and a root-owned regular file `identity.json` (mode 0600):

```json
{
  "role": "cmcalls-lab",
  "vmId": 106,
  "instanceId": "NEW-RANDOM-CANONICAL-UUID",
  "productUuid": "VERIFIED-VM106-PRODUCT-UUID"
}
```

The placeholders must be replaced with lowercase canonical UUIDs. Do not reuse a
working PBX marker, API key or identity. No real host UUID or secret belongs in
Git. The CLI requires the exact lab hostname, marker VM/role, root ownership,
no group/other write permissions, and an exact product UUID match. It refuses
an active `/etc/asterisk/crm-history.json` from the production integration. It
returns only the new instance UUID and current boot UUID, not the DMI identity.
These checks prevent accidental use of this tool on the original PBX; they do
not replace VM isolation or verify every possible SIP configuration.

Run health and a probe, check that counts are zero on the clean lab and capabilities
remain disabled. Disconnecting/stopping Asterisk must produce a sanitized error,
not an idle/healthy result. Do not stop a working PBX to test this.

Rollback removes only this script and its new marker from VM106. There is no
service to stop and no customer data, database or telephony configuration change.

## Synthetic validation

`python3 tests/cmcalls-diagnostic.py` uses temporary fixtures and short local
Python child processes. It never contacts Asterisk or a network. It checks host
and machine guards, production-config refusal, read/output bounds, argument and
command allowlists, sanitized parsing, subprocess timeout and cleanup.
