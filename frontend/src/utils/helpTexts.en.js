// src/utils/helpTexts.en.js -- I18N_V1 (9.12.2026)
// Engleski tekstovi pomoci (<HelpBox topic="..." />). Tema koje ovde jos nema prikazuje se iz
// helpTexts.js (srpski) -- prevodi se zajedno sa modulom kome pripada. **tekst** = podebljano.

export const HELP_EN = {
  calendar: {   // GLOBAL_CAL_V1
    title: 'How does the calendar work?',
    items: [
      'Each square is one schedule on that day. Hold the pointer over a day to see the names and times.',
      'It shows the scheduled scripts and patching of all tenants you have access to. The color marks the tenant and is changed in Admin → Tenants.',
      'Click a tenant to show only that one; you can select several. “All tenants” clears the selection.',
      'Click a day to open its runs. Past runs have an outcome, and “Open schedule” leads to the schedule in its tenant.',
      '**×N** means that the same schedule runs N times that day.',
    ],
  },
  schedules: {
    title: 'How does scheduling work?',
    items: [
      'Every schedule belongs to one category: **Scripts** (runs a script on the selected servers) or **Patching** (checks for or applies updates).',
      'A schedule can repeat (daily, weekly, monthly, every N minutes or hours) or run **once** — a one-time schedule pauses itself after it runs.',
      'A paused schedule does not run, but stays saved. “Run now” works even while it is paused.',
      '**Scripts take precedence:** while a script is running on a server, patching waits; if a script is scheduled within the next 30 minutes, applying updates and restarting wait for it to finish.',
      'Emails are sent according to each schedule’s setting (an alert on failure or always a report), to the recipients from the “Alerts” page.',
    ],
  },
  patchScope: {
    title: 'Patching policies — which servers do they apply to?',
    items: [
      'A **tenant policy** (“All servers of the tenant”) applies to all servers of the tenant that support patching.',
      'A **server policy** (“Selected servers”) applies to the servers checked in it and completely replaces the tenant policies for those servers — while it is active. If you pause it, the servers go back under the tenant policies.',   // PATCH_MULTI_V1
      'If several policies apply, all of them run, in the order they are scheduled.',
      'To exclude a server from automatic patching completely, turn on “No automatic patching” in the server window (Patching → server → Policy).',
      'On servers where a superadmin approves applying, a policy not saved by a superadmin only checks for updates.',
      'Applying does not start if less than 30 minutes remain until the end of the duration, and there is no restart after the duration expires.',
    ],
  },
  webproxyCa: {
    title: 'How do I import the CA certificate?',
    items: [
      'Device web interfaces on **https** (ESXi, Proxmox, iLO…) open through an https port of Server Manager. Without the imported CA certificate the browser shows a warning, which you can skip via “Advanced”.',
      '**Windows (Chrome, Edge, and Firefox when it uses the Windows certificates):** double-click the downloaded file → Install Certificate → Current User → “Place all certificates in the following store” → **Trusted Root Certification Authorities** → Finish.',
      '**Firefox (its own list):** Settings → Privacy & Security → Certificates → View Certificates → Authorities → Import → check “Trust this CA to identify websites”.',
      'For all computers in a domain the CA can be deployed through GPO (Computer Configuration → Policies → Windows Settings → Security Settings → Public Key Policies → Trusted Root Certification Authorities).',
      'The CA is local to this Server Manager and is used only for its proxy ports. After importing it, open the web interface again.',
    ],
  },
  inventory: {   // INVENTORY_V1
    title: 'How does the inventory work?',
    items: [
      'An **assigned** device has a person or a place (weighbridge, gatehouse, laboratory…). **Free** and **Retired** devices have no user, and earlier assignments stay in the history — click the row.',
      'Every equipment type has its own **tab**, and the tabs are grouped: choose a group on top and a type below. Filters and the search apply to all tabs, and one handover can cover different types (e.g. a laptop and a monitor).',
      'The **ID** is suggested automatically: entry date, type code (e.g. LT, MN) and the next number for that day. You can enter another one, and the codes are changed in the **Lists**.',
      '**Spare parts** are tracked by quantity. In, out and stock count change the quantity, and for out you can choose the device the part was installed in. There is a warning only if you enter a minimum.',
      '**Licenses** are records only, without expiry warnings. One assignment (a device, a person or both) takes one seat. The key is encrypted, only those who can edit the inventory see it, and every view is logged.',
      '**Purchases:** a PDF invoice is stored once, and everything bought is linked to it (devices, licenses, spare parts). When adding an item, the purchase is the second step: choose an existing one, add a new one or mark that there is no invoice. Items can be linked later in the Purchases tab.',
      'Retired devices are hidden until you choose them in the filter. **Deleting** is only for wrong entries.',
      '**Handovers and returns** are issued in the Documents tab or from an open device row. The document changes the assignment by itself, and the PDF stays the same even if the device is edited later.',
      '**Excel:** export only the open tab or the entire inventory, with one sheet per tab. A changed spare part quantity is imported as a stock count. You can edit an exported file and import it back. The import first shows what is new and what changes. An empty cell clears the value, a missing column leaves it alone, and a device missing from the file stays as it is.',
      'People are only a list and are not application accounts. Merge duplicate or misspelled names in the **Lists**.',
    ],
  },
};
