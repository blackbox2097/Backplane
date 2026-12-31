# 18. Reports

The **Reports** menu holds the client report, saved reports and the outage record the report is built from.

## Client report

A PDF for the selected tenant: system availability, availability by equipment type and by day, major outages with a description, planned outages, maintenance, interventions, recommendations and notes.

1. Choose the **period** and the **report language**. The period is a month, a **full year** or the **Last 2 weeks**, exactly 14 days up to the moment you download the PDF (a two-week report; its recommendations and notes are not remembered). The last full month with data is offered. If the month is not over, the report covers the period so far.
2. Review the **recommendations**. The application suggests them from the current state of the equipment; edit, delete or add your own.
3. Look at the **major outages**. If you know what happened, add a reason with the **pencil** in the row: it is added to all devices in that outage. In the same window, **Planned outage** moves the whole outage to planned outages. Otherwise an automatic description is used. If the client should also see minor outages, turn on **Add the list of all outages to the PDF**.
4. Add **interventions**, on-site and remote: the date and what was done. They are saved right away and tied to the date, so you can add them during the month, and the same entry applies to every report that covers that date.
5. Add **notes** if you like, free text at the end of the report. Empty sections are left out of the PDF.
6. **Download PDF**. The recommendations and notes are remembered at that point, and the PDF is kept in **Saved reports**.

**Consecutive events are one row.** Major outages at the same location with the same reason (or without a reason), with a break of up to 12 hours, are merged and marked with how many there were, e.g. "3 separate times". The duration is the sum. The same applies to planned outages, except that their duration runs from start to end and the number is not shown. In Outages they stay separate.

**Planned outages** are a separate table in the PDF, below major outages: from when to when, what was done and on which equipment, and the duration. Server updates and restarts are not in it, because there are too many; they are shown only on the page, unless you add a reason to them. The annual report has at most the 10 longest; all of them come with the list of all outages.

**TeamViewer remote support.** The report has the number of connections and their total duration on the first page, and the list (date, time, computer) at the end. The list is turned off with **Add the list of connections to the PDF**, which is remembered in the browser for each tenant. In the annual report it is off until you turn it on. Who connected is shown only on the page, not in the PDF.

- A superadmin sets it up with the **Set up** button in that part of the page. The first time, a **script token** is entered: in the TeamViewer console, in the company administration under Apps, with permission to read connections. It applies to all tenants.
- **Users** and **groups** are chosen for each tenant. Groups named like the tenant are suggested, and there can be several, both old and **managed**. The selection is remembered and applies to earlier periods too.
- Every connection counts, however short, and the duration is the sum of all of them. Connections to computers **without a group** are not counted.
- Connections are read every hour and kept in the application for three years; the first time from the start of last year, or as far back as TeamViewer has them. Use **Read now** in the same window when you need the latest ones.
- TeamViewer records only connections made while the user is signed in to their account.

**Zammad tickets.** The first page shows how many tickets were received and resolved in the period, and **Add the list of tickets to the PDF** also adds the list: date, number, title and status, without names.

- A superadmin enters the address and token once (in Zammad, in the profile under Token Access, with the `ticket.agent` permission) and chooses **organizations** for each tenant. Those named like the tenant are suggested.
- The **eye** in a row leaves a ticket out of the report, both the numbers and the list. Tickets merged into another one are not counted.
- A ticket that was reopened and closed again counts as resolved on its last closing. The status in the list is the current one, for earlier periods too.
- Tickets are read every hour and kept for three years, like TeamViewer connections.

**Turning on and off.** The switch in **TeamViewer remote support** and **Zammad tickets** turns that whole section on or off in the report for the selected tenant. When it is off, it is not in the PDF, and the selection of users, groups and organizations is kept.

The **annual report** covers the calendar year, from 1 January to 31 December. While the year is not over, it covers the period so far. Instead of availability by day it has an overview by month: availability, the number of
major outages and the number of interventions. It names at most the 10 longest major outages; all outages and the full list of interventions come with **Add the list of all outages to the PDF**. Availability is calculated from
the date the outage record starts, and the report states that date. Interventions can also be added for earlier months.

**How it is calculated**

- **Availability** is the time without outages relative to the time monitoring was running, for equipment that is monitored now. Planned outages do not lower it. It is rounded down, so 100.00% means there
  really were no outages.
- **Uptime decides whether an outage counts.** When a device comes back, its uptime is checked. If it was running all along, only the connection was lost, so the outage does not lower availability and is
  not counted. Servers, network devices and NAS report uptime. A UPS does not, so the equipment that disappeared and came back together with it decides. Websites and services always count.
  Connection losses are listed below the others on the report page and do not go into the PDF.
- An **outage in the report** is one event. Devices that go down within 5 minutes of each other are counted together, and so is a device that goes down again within 10 minutes of coming back.
  At the same location it is also one outage when they did not go down together, if one went down while the other was still unavailable and they came back within 10 minutes of each other.
- A **planned outage** is an outage confirmed by at least one of these: an update or restart of that server, a scheduled script that restarts it, or a task of that tenant in the Calendar at the same time. An all-day task counts
  only if its title or note mentions the device or location. Personal tasks are ignored. A mark changed by hand in Outages takes precedence, and without confirmation an outage is not planned. The report page shows where each one comes from.
- **Monitoring was down:** at once (within 5 minutes) at least 80% of the tenant's devices disappear, no fewer than 5, and of those whose uptime is known at least 80% kept running. It does not lower availability, not even for
  devices that started again meanwhile, because it is not known how long they were off. It has its own list on the report page. The client sees it only when you add a reason, as one row. To count a device, set it to **Counted** in Outages.
- **A connection loss with a reason** is shown to the client, and availability stays the same.
- If a planned outage takes longer than planned, the rest counts as an outage. You can change that in Outages.
- **Running on UPS** is not an outage and is not mentioned in the report, because a UPS only sees the power where it stands. It is used for the "Power failure" description.
- A **major outage** lasts over 15 minutes and affects a server, NAS, website or service, or at least 5 devices, or anything that was down for 8 hours. The client sees these by name, and only the number of minor ones.
  Only devices that were gone for over 15 minutes are listed with a major outage.
- **A device that was off** counts until it started again, even if the connection to it came back later.
- **Availability by day:** the height of a bar is the availability on that day, from 0 to 100%. Days with a major outage are yellow. When an outage lasts several days, all of them are yellow and the table shows both dates.

The **description** is put together from the data, and a reason entered in Outages takes precedence:

- "Power failure": a UPS at the same location was running on battery at the time, so the location of the UPS should start the same as that of the equipment, e.g. "Office" and "Office server room".
- "The equipment had no power": at least three devices at the same location were off together for over 15 minutes.
- "The device was off or restarted": its uptime shows it.
- "The device was not available": it is not known whether it was running.

**When something is recommended:** a server disk from 85%, NAS storage from 80%, a UPS reporting a weak battery or a battery 4 years old or older (the date is entered when editing the UPS), a domain expiring within 60 days.

Your company's **logo** is added by the superadmin with the **Logo** button on the same page. It applies to the reports of all tenants.

## Saved reports

Every downloaded PDF is kept for a year, separately for each tenant. Click a row to open it; it can also be downloaded or deleted. The latest one is kept for each period and language: if you create the same report again, the
new one replaces the old one. A report created before the end of the month or year shows the date its data goes up to.

## Outages

The **Outages** page keeps what went down, when and for how long: servers, network devices, NAS, UPS, websites
and services. For a UPS it also records time on battery. The record is not removed after 30 days like Logs,
and an outage stays in it even after the device is deleted.

- **Group:** outages at the same location that happened together (within 5 minutes, or overlapping and back together) are shown in one row. Click the row to see the individual devices; a reason added in the row goes to
  the whole group. Clear the checkbox to turn grouping off; the browser remembers it.
- **Period, device kind and search** are above the list. Outages that started earlier but lasted into the period are shown too.
- **Started** is the last successful check before the failure. Warnings (e.g. a full disk) are not outages.
- **Planned:** a failure during patching or a restart is marked automatically. If the device stays unavailable
  afterwards, the mark is yellow and shows until when it was planned. It can also be turned on and off by hand.
- **What happened:** "no connection" (by its uptime the device kept running, it just could not be seen), "was off" (it really was off or restarted) or "unavailable" (not known).
- **In the monthly report:** in the same window as the reason you can decide by hand whether an outage counts, e.g. when a link failure really stopped the client's work.
- **Reason** (e.g. "power failure") is added with the button in the row. For several outages at once, tick them and choose **Add reason**.
- **Monitoring was not running:** periods when the application itself was stopped or without internet, so nothing is known about the devices.

On the first upgrade, outages are taken over from Logs, so at most 30 days back.
