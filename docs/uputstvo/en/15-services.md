# 15. Sites and services

The **Services → Sites and services** page checks what people use: whether a site opens, whether a service answers and whether a DNS
record is right. A server can be up while the site on it is down, so one does not show the other. Adding and changing requires the
“Managing sites and services” permission.

## What can be checked

| Kind | What is checked | Example |
|---|---|---|
| **Site** | Whether the address responds, the HTTP code, expected text on the page, SSL certificate expiry | `https://www.company.com` |
| **Port** | Whether the service answers on the port | mail server (25, 993), RDP (3389), a database |
| **DNS** | Whether the name has a record (A, AAAA, CNAME, MX, TXT, NS) and the value is the expected one | MX record of a domain |

Checks run from the server that runs the application, so internal services it can reach can be monitored too.

## Adding

**Add service**, then choose the kind and enter a name and an address. The **Check** button shows the result right away, before saving.

- **Expected text** (site): text that must be on the page, e.g. the company name. It catches the case when the server responds but gives
  an empty page or someone else's content. Text that the page loads later with JavaScript is not seen.
- **Expected HTTP code** (site): empty means 200–399. For a page that asks for a sign-in enter e.g. `401`.
- **Warn before expiry** (https): empty means 14 days, 0 means that expiry is not tracked.
- **Verify the SSL certificate** (https): turn off only for devices and internal services with their own certificate.
- **DNS server:** by default the one the application server uses. If the internal DNS gives an internal address for the site and you
  want to check the public one, choose **Public**.
- **Check every:** 60 seconds by default, at least 30.
- **Runs on servers** (optional): the servers this service depends on. The application does not guess them. For a site behind a reverse
  proxy, select both the web server and the proxy.

## Statuses

| Status | Meaning |
|---|---|
| **Online** | The last check succeeded |
| **Warning** | The service works, but the SSL certificate expires soon or the server does not send the intermediate certificate |
| **Offline** | 3 checks in a row failed; the reason is below the status |

While failed checks are being counted the status stays the same, but the reason is already shown. An expired or invalid certificate
means **Offline**, because a browser does not open such a site without a warning.

**Availability** is the percentage of successful checks in the last 24 hours and 30 days. Every check counts, including one that did not
lead to the Offline status. Clicking a row opens the history: availability by period (green, yellow, red) and response time, up to a year.

**“The server does not send the intermediate certificate”** means that the full certificate chain is not installed on the site. Browsers
complete it themselves, so the site opens, but other programs (`curl`, connections between servers, some mobile applications) report an
error. The fix is on the site's server: next to the certificate, install the `.ca-bundle` file sent by the issuer.

## When the application server has no internet

All public sites would then look as if they were down. So the application first checks its own connection: without internet, checks of
public addresses are paused, the status stays the same and that time does not count towards availability. When the connection is back,
**one email** arrives for the whole outage (one shorter than 2 minutes is only written to the Logs). Internal services are checked as usual in the meantime.

## During patching

While any server from **Runs on servers** is being updated or restarted, a “patching” mark is shown next to the status. Status changes are
written to the Logs, but no email is sent, automation rules are not started, and the checks from that period do not count towards
availability. If the service still does not work when the muting ends (chapter 6), the email arrives then. A service without selected
servers is not muted.

## Notifications

The email for a service that is down and for its recovery follows the switches in **Alerts** (chapter 9), in the summary email. The
**Email for warnings** switch in the form turns off only the certificate warnings of that site. The events “down”, “in warning” and
“works again” can also start a rule in Automation (chapter 8).
