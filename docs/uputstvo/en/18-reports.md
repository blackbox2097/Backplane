# 18. Reports

The **Reports** menu holds the monthly client report and the outage record it is built from.

## Monthly report

A one-page PDF for the selected tenant: system availability, number of incidents, planned work, availability by equipment type, days of the month, maintenance and recommendations.

1. Choose the **month** and the **report language**. The last full month with data is offered. If the month is not over, the report covers the period so far.
2. Review the **recommendations**. The application suggests them from the current state of the equipment; edit, delete or add your own.
3. If the client should see individual incidents, turn on **Add the list of all incidents to the PDF**. Without it they only see the number and the days.
4. **Download PDF**. The recommendations are saved at that point, so you can create the same report again.

**How it is calculated**

- **Availability** is the time without outages relative to the time monitoring was running, for equipment that is monitored now. Planned work does not lower it. It is rounded down, so 100.00% means there
  really were no outages.
- **Uptime decides whether an outage counts.** When a device comes back, its uptime is checked. If it was running all along, only the connection was lost, so the outage does not lower availability and is
  not an incident. Servers, network devices and NAS report uptime. A UPS does not, so the equipment that disappeared and came back together with it decides. Websites and services always count.
  Connection losses are listed below the incidents on the report page and do not go into the PDF.
- An **incident** is one event. Devices that go down within 5 minutes of each other are counted together, and so is a device that goes down again within 10 minutes of coming back.
- If planned work takes longer than planned, the rest counts as an incident. You can change that in Outages.
- **Running on UPS** is not an incident; it is shown under Maintenance.

**When something is recommended:** a server disk from 85%, NAS storage from 80%, a UPS reporting a weak battery or a battery 4 years old or older (the date is entered when editing the UPS), a domain expiring within 60 days.

Your company's **logo** is added by the superadmin with the **Logo** button on the same page. It applies to the reports of all tenants.

## Outages

The **Outages** page keeps what went down, when and for how long: servers, network devices, NAS, UPS, websites
and services. For a UPS it also records time on battery. The record is not removed after 30 days like Logs,
and an outage stays in it even after the device is deleted.

- **Period, device kind and search** are above the list. Outages that started earlier but lasted into the period are shown too.
- **Started** is the last successful check before the failure. Warnings (e.g. a full disk) are not outages.
- **Planned:** a failure during patching or a restart is marked automatically. If the device stays unavailable
  afterwards, the mark is yellow and shows until when it was planned. It can also be turned on and off by hand.
- **What happened:** "no connection" (by its uptime the device kept running, it just could not be seen), "was off" (it really was off or restarted) or "unavailable" (not known).
- **In the monthly report:** in the same window as the reason you can decide by hand whether an outage counts, e.g. when a link failure really stopped the client's work.
- **Reason** (e.g. "power failure") is added with the button in the row. For several outages at once, tick them and choose **Add reason**.
- **Monitoring was not running:** periods when the application itself was stopped or without internet, so nothing is known about the devices.

On the first upgrade, outages are taken over from Logs, so at most 30 days back.
