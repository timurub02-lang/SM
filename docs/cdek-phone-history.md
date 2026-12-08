# Mobile CDEK phone history

Administrators can click the phone in a mobile order card to read CDEK history.
The server derives the phone from that order and checks the signed-in employee.
Desktop behavior is unchanged. The table shows order date, status and cash on delivery,
with no implicit date cutoff. Incomplete results and expired access are reported as
errors, never as an empty history. No client/order/financial data is modified.

The independently provisioned read-only service uses the previously authorized CDEK
browser session. Configure CDEK_HISTORY_URL and CDEK_HISTORY_TOKEN privately; never
commit credentials, profiles, infrastructure addresses or live response fixtures.
Browser login and SMS are entered directly in the embedded remote browser. The service must stay
private and authenticated. CRM publication does not automatically install the service.

Validation: tests/cdek-phone-history.mjs checks normalization, pagination, money and
provider failures. tests/cdek-phone-history-http.mjs checks roles, actor spoofing,
server-derived phone, unknown orders, no-store responses, empty results and failures
on a synthetic database and fake service. No real calls or order mutations occur.

The optional browser route requires a separately installed same-origin reverse proxy.
Every asset and WebSocket upgrade must authenticate the real CRM session through
/api/cdek/browser-auth: administrators only, impersonation denied. The internal bridge
requires its private credential and an exact configured CDEK_BROWSER_ORIGIN for
WebSocket upgrades. Never expose the upstream service directly. Browser cookies,
passwords and SMS codes are not collected by a CRM form. WebSockets reconnect through
session authorization at most every five minutes. CRM logout/revocation is enforced
on the next connection. The noVNC keyboard control supports touch-device text entry.
