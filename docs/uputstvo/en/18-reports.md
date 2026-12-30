# 18. Reports

The **Reports** menu holds the monthly client report and the outage record it is built from.

## Monthly report

A one-page PDF for the selected tenant: system availability, availability by equipment type and by day, major outages with a description, planned work, maintenance and recommendations.

1. Choose the **period** and the **report language**. The period is a month or the **Last 2 weeks**, exactly 14 days up to the moment you download the PDF (a two-week report; its recommendations are not saved). The last full month with data is offered. If the month is not over, the report covers the period so far.
2. Review the **recommendations**. The application suggests them from the current state of the equipment; edit, delete or add your own.
3. Look at the **major outages**. If you know what happened, add a reason with the **pencil** in the row: it is added to all devices in that outage. Otherwise an automatic description is used. If the client should also see minor outages, turn on **Add the list of all outages to the PDF**.
4. **Download PDF**. The recommendations are saved at that point, so you can create the same report again.

**How it is calculated**

- **Availability** is the time without outages relative to the time monitoring was running, for equipment that is monitored now. Planned work does not lower it. It is rounded down, so 100.00% means there
  really were no outages.
- **Uptime decides whether an outage counts.** When a device comes back, its uptime is checked. If it was running all along, only the connection was lost, so the outage does not lower availability and is
  not counted. Servers, network devices and NAS report uptime. A UPS does not, so the equipment that disappeared and came back together with it decides. Websites and services always count.
  Connection losses are listed below the others on the report page and do not go into the PDF.
- An **outage in the report** is one event. Devices that go down within 5 minutes of each other are counted together, and so is a device that goes down again within 10 minutes of coming back.
  At the same location it is also one outage when they did not go down together, if one went down while the other was still unavailable and they came back within 10 minutes of each other.
- **Planned work** is an outage confirmed by at least one of these: an update or restart of that server, a scheduled script that restarts it, or a task of that tenant in the Calendar at the same time. An all-day task counts
  only if its title or note mentions the device or location. Personal tasks are ignored. A mark changed by hand in Outages takes precedence, and without confirmation an outage is not planned. The report page shows where each one comes from.
- **Monitoring was down:** at once (within 5 minutes) at least 80% of the tenant's devices disappear, no fewer than 5, and of those whose uptime is known at least 80% kept running. It does not lower availability, not even for
  devices that started again meanwhile, because it is not known how long they were off. It has its own list on the report page. The client sees it only when you add a reason, as one row. To count a device, set it to **Counted** in Outages.
- **A connection loss with a reason** is shown to the client, and availability stays the same.
- If planned work takes longer than planned, the rest counts as an outage. You can change that in Outages.
- **Running on UPS** is not an outage and is not mentioned in the report, because a UPS only sees the power where it stands. It is used for the "Power failure" description.
- A **major outage** lasts over 15 minutes and affects a server, NAS, website or service, or at least 5 devices, or anything that was down for 8 hours. The client sees these by name, and only the number of minor ones.
  Only devices that were gone for over 15 minutes are listed with a major outage.
- **A device that was off** counts until it started again, even if the connection to it came back later.
- **Availability by day:** the height of a bar is the availability on that day, from 0 to 100%. Days with a major outage are yellow.

The **description** is put together from the data, and a reason entered in Outages takes precedence:

- "Power failure": a UPS at the same location was running on battery at the time, so the location of the UPS should start the same as that of the equipment, e.g. "Office" and "Office server room".
- "The equipment had no power": at least three devices at the same location were off together for over 15 minutes.
- "The device was off or restarted": its uptime shows it.
- "The device was not available": it is not known whether it was running.

**When something is recommended:** a server disk from 85%, NAS storage from 80%, a UPS reporting a weak battery or a battery 4 years old or older (the date is entered when editing the UPS), a domain expiring within 60 days.

Your company's **logo** is added by the superadmin with the **Logo** button on the same page. It applies to the reports of all tenants.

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
