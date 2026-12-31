// src/utils/helpTexts.en.js -- I18N_V1 (9.12.2026)
// Engleski tekstovi pomoci (<HelpBox topic="..." />). Tema koje ovde jos nema prikazuje se iz
// helpTexts.js (srpski) -- prevodi se zajedno sa modulom kome pripada. **tekst** = podebljano.

export const HELP_EN = {
  reports: {   // REPORTS_V1
    title: 'How is the report calculated?',
    items: [
      '**Availability** is the time without outages relative to the time monitoring was running. Planned outages do not lower it, and it is rounded down.',
      'When a device comes back, its **uptime** is checked. If it kept running, only the connection was lost and the outage is not counted. UPS devices and services do not report uptime.',
      'An **outage** in the report is one event: devices that go down within 5 minutes of each other are counted together, e.g. in a power failure. A UPS running on battery is not an outage.',
      'A **major outage** lasts over 15 minutes and affects a server, NAS, website or service, or at least 5 devices, or anything that was down for 8 hours. The client sees these by name, and only the number of minor ones.',
      'The **description** is put together automatically: “Power failure” when a UPS at the same location was running on battery, “The equipment had no power” when several devices were off together. A reason entered in Outages takes precedence.',
      'A **planned outage** is only what a Calendar task or a server update and restart confirms. An all-day task has to mention the device or location.',
      '**Recommendations** are suggested from the current state: a full disk (85%) or NAS (80%), the UPS battery, a domain expiring within 60 days. Edit them as you like; they are saved when you download the PDF.',
      '**Interventions** are saved right away and tied to a date, so add them as you do them: they go into every report that covers that date.',
      'The **annual report** covers the calendar year. Availability is calculated from the date the outage record starts, and the PDF states that date.',
    ],
  },
  errorLogs: {   // ERRORLOG_V1
    title: 'How do Error logs work?',
    items: [
      'Every 5 minutes **errors, warnings and failed logins** are read from Linux and Windows servers, and on Docker hosts also errors from containers. The whole log stays on the server.',
      'Identical messages are **one row** with a repeat count. Click a row to see the latest entries and the log around that time.',
      'The **urgency** comes from our rules, not from the level in the log, because Windows also writes harmless things as errors. Unrecognized entries are “Watch” and are never hidden on their own.',
      'Entries around server shutdown and startup do not raise a problem, except urgent ones.',
      '**Mute** or **Change urgency** applies to that server, the tenant or everything. “Resolved” returns to the list if it happens again, and a row closes on its own after 7 days without repeats.',
      'A full disk, high RAM, RAID, patching, websites and server outages are **not here**, because they have their own place.',
    ],
  },
  outages: {   // OUTAGES_V1
    title: 'How does the outage record work?',
    items: [
      'This keeps **what went down, when and for how long**, even after a device is deleted. Unlike Logs, it is not removed after 30 days.',
      'The start is the last successful check before the failure, so the time needed to confirm it counts as outage. Warnings (e.g. a full disk) are not outages.',
      'A failure during patching or a restart is marked **planned** automatically. You can also turn that on or off by hand.',
      '**No connection** means that by its uptime the device kept running and just could not be seen. **Was off** means it really was off or restarted. **Unavailable**: not known.',
      'Outages at the **same location** that happened together are in one row. Click it to see the individual devices; a reason goes to the whole group.',
      'Add a **reason** with the button in the row, or tick several outages and add it to all of them at once, e.g. after a power failure.',
      'While the application itself is stopped, nothing is known about the devices. Those periods are listed above the table.',
    ],
  },
  domains: {   // DOMAINS_V1
    title: 'How does domain monitoring work?',
    items: [
      'The list is built from **Sites and services**: www.firma.rs and mail.firma.rs give one domain, firma.rs. When you delete the last service, the domain disappears too. “Add domain” is only for domains without a service, e.g. mail only.',
      'A warning about registration expiry arrives **30, 14, 7 and 1 day ahead**, and when it expires. The date is also shown in the Calendar.',
      'A change of name servers, MX, SPF, DMARC or registrar is emailed with the old and the new value, once a second check confirms it.',
      '**Mail records:** green is OK, yellow could be better, red needs fixing. This is shown only here; it sends no email and does not change the status.',
      'Notifications go to the tenant’s alert recipients. You can enter **another email** for a domain, and then its notifications go only there.',
      'Turn off a domain that is not yours (e.g. a provider’s site) when editing it: “Monitor this domain”.',
    ],
  },
  services: {   // SERVICES_V1
    title: 'How does monitoring of sites and services work?',
    items: [
      '**Site** checks whether the address responds and, if you enter it, whether the page contains a certain text. This also shows when an error or an empty page opens instead of the site.',
      '**Port** only checks whether the service answers (e.g. mail, RDP, a database). **DNS** checks whether the name has a record and, if you enter it, whether the value is the expected one.',
      'Offline is reported only after **3 failed checks in a row**. Availability counts every check, so even a short outage lowers the percentage a little.',
      'For https addresses the expiry of the SSL certificate is tracked: the warning comes 14 days ahead, or as many as you enter.',
      'Everything is checked from the server that runs the application. If your internal DNS gives an internal address for the site, choose **Public DNS** to check the public one.',
      'When that server has no internet, checks of public addresses are paused. When the connection is back, one email arrives for the whole outage.',
    ],
  },
  calendar: {   // GLOBAL_CAL_V1
    title: 'How does the calendar work?',
    items: [
      'Each square is one schedule on that day. Hold the pointer over a day to see the names and times.',
      'It shows the scheduled scripts and patching of all tenants you have access to. The color marks the tenant and is changed in Admin → Tenants.',
      'Click a tenant to show only that one; you can select several. “All tenants” clears the selection.',
      'A **task** is a plan for people (e.g. replacing a disk), while a **schedule** is run by the application. An “Only me” task is not visible to anyone else.',
      'A reminder for a task comes to the bell and by email. Enter your address in the user menu → My email.',
      'Click a day to open its runs: you can edit a schedule or run it right away, and past runs show the result. “New schedule” for that date is there too.',
      'A red border means that two jobs overlap on the same server. Click the day to see with what, and what will happen.',
      '**×N** means that the same schedule runs N times that day.',
    ],
  },
  schedules: {
    title: 'How does scheduling work?',
    items: [
      'Every schedule belongs to one category: **Scripts** (runs a script on the selected servers) or **Patching** (checks for or applies updates).',
      'A schedule can repeat (daily, weekly, monthly, every N minutes or hours) or run **once** — a one-time schedule pauses itself after it runs.',
      'A paused schedule does not run, but stays saved. “Run now” works even while it is paused.',
      '**Patching waits for a script:** while a script runs on the server, or if one is scheduled within the next 30 minutes, updates are not installed.',
      '**A script waits for patching** if installing or a restart is already in progress, up to 30 minutes. After that it runs only on the free servers, and an email is sent for the others.',
      'Emails are sent according to each schedule’s setting (an alert on failure or always a report), to the recipients from the “Alerts” page.',
    ],
  },
  patchScope: {   // PATCH_PLAIN_V1
    title: 'Which servers does scheduled patching cover?',
    items: [
      'A schedule works on the servers written in it: **All servers of the tenant** (including those added later) or **Selected servers**. Schedules do not affect one another.',
      'If several schedules cover the same server, all of them run, in the order they are scheduled. Two never run at the same time in the same tenant.',
      'To keep all schedules away from a server, turn on “No automatic patching” (Patching → server → Scheduled).',
      'On servers where a superadmin approves applying, a schedule not saved by a superadmin only checks for updates.',
      'Applying does not start if less than 30 minutes remain until the end of the duration, and no restart is done after the duration has expired.',
    ],
  },
  webproxyCa: {
    title: 'How do I import the CA certificate?',
    items: [
      `Device web interfaces on **https** (ESXi, Proxmox, iLO…) open through an https port of ${__APP_NAME__}. Without the imported CA certificate the browser shows a warning, which you can skip via “Advanced”.`,
      '**Windows (Chrome, Edge, and Firefox when it uses the Windows certificates):** double-click the downloaded file → Install Certificate → Current User → “Place all certificates in the following store” → **Trusted Root Certification Authorities** → Finish.',
      '**Firefox (its own list):** Settings → Privacy & Security → Certificates → View Certificates → Authorities → Import → check “Trust this CA to identify websites”.',
      'For all computers in a domain the CA can be deployed through GPO (Computer Configuration → Policies → Windows Settings → Security Settings → Public Key Policies → Trusted Root Certification Authorities).',
      `The CA is local to this ${__APP_NAME__} and is used only for its proxy ports. After importing it, open the web interface again.`,
    ],
  },
  inventory: {   // INVENTORY_V1
    title: 'How does the inventory work?',
    items: [
      'An **assigned** device has a person or a place (weighbridge, gatehouse, laboratory…). A **free** device has no user, and earlier assignments stay in the history — click the row.',
      'Every equipment type has its own **tab**, and the tabs are grouped: choose a group on top and a type below. Filters and the search apply to all tabs, and one handover can cover different types (e.g. a laptop and a monitor).',
      'The **ID** is suggested automatically: entry date, type code (e.g. LT, MN) and the next number for that day. You can enter another one, and the codes are changed in the **Lists**.',
      '**Spare parts** are tracked by quantity. In, out and stock count change the quantity, and for out you can choose the device the part was installed in. There is a warning only if you enter a minimum.',
      '**Licenses** are records only, without expiry warnings. One assignment (a device, a person or both) takes one seat. The key is encrypted, only those who can edit the inventory see it, and every view is logged.',
      '**Purchases:** a PDF invoice is stored once, and everything bought is linked to it (devices, licenses, spare parts). When adding an item, the purchase is the second step: choose an existing one, add a new one or mark that there is no invoice. Items can be linked later in the Purchases tab.',
      '**Write-off** has two steps: a returned device is moved to the Write-off tab with **Mark for write-off**, and the write-off is confirmed there, for several devices at once if needed. Until it is confirmed, the device can return to free. **Deleting** is only for wrong entries.',
      '**Handovers and returns** are issued in the Documents tab or from an open device row. The document changes the assignment by itself, and the PDF stays the same even if the device is edited later.',
      '**Excel:** export only the open tab or the entire inventory, with one sheet per tab.',
      { only: 'import', text: '**Import:** you can edit an exported file and import it back. A changed spare part quantity is imported as a stock count. The import first shows what is new and what changes. An empty cell clears the value, a missing column leaves it alone, and a device missing from the file stays as it is.' },
      'People are only a list and are not application accounts. Merge duplicate or misspelled names in the **Lists**.',
    ],
  },
  topology: {   // TOPOLOGY_V1
    title: 'How does the network map work?',
    items: [
      '**Scan** asks the network devices at the open location (read-only) what they see on their ports and builds its map from that. Manual changes stay.',
      'Every **location** of network devices has its own map. Servers, NAS and UPS devices are on the map of the device they are connected to.',
      'The line color is the speed (gray below 10G, **blue** for 10G and faster), **yellow** is fiber, **pink** is DAC and **purple** is VPN. A **dashed** line is an assumed link (from MAC tables), and a **dotted** one is wireless. The label on the edge of a card is the port of that device.',
      'A dashed yellow frame is a device that is not monitored, but a neighbor reported it. A switch that announces itself to no one cannot be seen.',
      'The number in the corner of a card is the computers, phones and other unmonitored devices connected to it.',
      'The dots on the lines are the **traffic** in its real direction: faster and denser means more traffic.',
      'Clicking a network device **expands** it with its real ports and the links going into them, and clicking a line opens the link details.',
      '**Follow a VLAN** highlights where the selected VLAN passes and where it stops. VLANs are read during a scan.',
      'When a device goes down it is red, and the devices behind it are gray.',
      '**Download PDF** creates a document with the whole map of the location, for clients and partners. IP addresses are included only if selected.',
    ],
  },
};
