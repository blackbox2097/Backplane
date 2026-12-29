# 9. Alerts, emails and logs

## Alerts (email notifications)

The **Alerts** page sets, per tenant, to whom and when emails are sent. The settings can be changed
by a user with the “Managing servers” permission; others can only view them.

For emails to arrive at all, the superadmin must set up the SMTP server (Admin → SMTP).

**Email alerts on** is the tenant's main switch: when it is off, nothing is sent for the tenant.

**Recipients** — a list of email addresses. Without any address, emails are not sent even when
alerts are on. For each address the **email language** is chosen (English / Srpski) — when adding it
and later in the list; the same summary is sent to every recipient in their language. Recipients
that existed before the translation receive Serbian; new ones get English by default.

**When to send alerts:**

| Group | Switches |
|---|---|
| Servers | Server goes offline · Server recovers · Warning (CPU/RAM/disk threshold exceeded) · Pool/RAID problem and recovery (immediately, once) |
| Network devices | Device goes offline · Device recovers · Warning (port errors) |
| UPS | On battery / battery low (immediately) · Recovery and power restoration (immediately) · Unavailable · Warning (replace battery, overload, bypass) |
| NAS | Pool problem and recovery (immediately, once) · Warning · New event from the NAS · Unavailable · Recovery |
| Sites and services | Down (3 failed checks in a row) · Works again · SSL certificate warning |
| Domains | Registration expiry (30, 14, 7 and 1 day ahead, expired, renewed) · Change of name servers, mail records or registrar |
| Script execution | Failed execution · Report after every execution |

Besides the tenant switches, every server, network device, NAS and https site has its own **Email for warnings**
switch. It turns off only the warning emails of that device; offline and recovery follow the tenant
switches. Monitored Docker containers use the server switches.

## Summary email

Status changes are not sent one by one. Every 5 minutes **one email per tenant** arrives with all
changes from that period:
- grouped: offline first, then warnings, then recoveries
- every device with the tenant name, in the form “[Tenant] Server”; the tenant name is also in the
  email subject
- if a device changed its status several times in that period, the whole chain of changes and their
  number is shown
- if a hypervisor went down, its VM servers are shown under it

That is why an email about a device going down arrives with a delay of up to 5 minutes, plus the time
needed to confirm it (see “Statuses” in chapter 1).

**Exceptions that are sent immediately:** UPS on battery, battery low, power restoration and a short
power outage (chapter 4), and a pool problem on a NAS and its recovery (chapter 12).

During patching a server and the services on it do not send status change emails; if the problem remains, the email arrives afterwards (chapter 6). Scheduled jobs have their
own email settings (chapter 7), but use the same recipients and the same main switch.

## Outages

The **Outages** page keeps what went down, when and for how long: servers, network devices, NAS, UPS, websites
and services. For a UPS it also records time on battery. The record is not removed after 30 days like Logs,
and an outage stays in it even after the device is deleted.

- **Period, device kind and search** are above the list. Outages that started earlier but lasted into the period are shown too.
- **Started** is the last successful check before the failure. Warnings (e.g. a full disk) are not outages.
- **Planned:** a failure during patching or a restart is marked automatically. If the device stays unavailable
  afterwards, the mark is yellow and shows until when it was planned. It can also be turned on and off by hand.
- **Reason** (e.g. "power failure") is added with the button in the row. For several outages at once, tick them and choose **Add reason**.
- **Monitoring was not running:** periods when the application itself was stopped or without internet, so nothing is known about the devices.

On the first upgrade, outages are taken over from Logs, so at most 30 days back.

## Logs

The **Logs** page shows everything that happened in the tenant: user actions (sign-ins, changes,
runs, deletions) and system events (status changes, alerts, scheduled executions, patching).

- **Category filters:** All, Servers, Network devices, Network map, UPS, NAS, Services, Outages, Patching, Scripts, Scheduling,
  Sign-ins, Terminal, SSH keys, Tenant/Users.
- **Search** (user, ID, text), **Status** (successful / failed), **From date** and **To date**.
- Clicking a row opens the details: who, from which IP address, on what and with what result (e.g. a
  status change with its reason, the outage duration, the server, the script, the web proxy port).
- **Export CSV** exports the logs according to the current filters.

The superadmin also has **Admin → Logs (all tenants)**, with the same filters for all tenants
together.

Logs and the script execution history are kept for **30 days**.

## Common situations

**Emails do not arrive.** Check in order:
1. SMTP is set up (Admin → SMTP) and the test email (“Send test”) arrives.
2. On the Alerts page the main switch is on and there is at least one recipient.
3. The switch for that kind of event is on.
4. For warnings: “Email for warnings” is on for the device.
5. The server was not being patched.
6. The email is not in the spam folder.

**Too many emails because of one device.** The device changes status around the threshold or has an
unstable connection. Raise the threshold for that server, turn off the warning email for that device,
or fix the cause (cable, port, network).
