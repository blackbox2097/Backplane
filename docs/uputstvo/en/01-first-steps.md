# 1. First steps

## Login

The application opens in a browser at the address of the server it is installed on (e.g.
`http://192.168.1.10`). You log in with a username and a password.

- After **5 failed attempts within 15 minutes**, login for that username is blocked for 15 minutes.
- You are logged out after **2 hours of inactivity** (mouse, keyboard), and at the latest **12 hours** after login, even with a terminal open.
- With **Stay signed in**, the login lasts **30 days** with no inactivity logout. Use it only on your own computer, or on a screen that always shows the Dashboard.
- The password is changed in the user menu (top right) → “Change password”.
- After installation there is only the `superadmin` account with the password `ChangeMe123!`. Change
  the password right away.

## Language

The interface is available in **English** (default) and **Serbian**. The language is chosen in the
user menu (EN / SR) or on the login page. It is saved per user, so it applies on every computer. The
superadmin can also set the language of an operator (Admin → Operators).

- Dates are always `21.12.2026` and times `14:05` (24-hour), whatever the language of the application or the
  browser. Only the names of days and months follow the language.
- Dates and times can be typed (`2112` or `930` also work) or picked from the pop-up. The up and down arrows change
  the day, or the hour or minute.
- Error messages, warning reasons (e.g. “CPU 95% (threshold 90%)”) and patching diagnoses are shown
  in the language of the user, also for older records.
- Emails are sent in the language chosen for each recipient (chapter “Alerts, emails and logs”).

## Tenants

A tenant is one client or one unit (a company, a site). Servers, network devices, UPS devices, NAS
devices, scripts, schedules and email recipients belong to a tenant.

- The active tenant is chosen at the top of the page. Almost all pages show data only for the
  selected tenant; changing the tenant refreshes the page right away.
- The Dashboard is the exception: it shows all tenants the user has access to.
- Until a tenant exists, pages that need one (Servers, Inventory and the others) open the form for the first
  tenant right away for the superadmin; an operator is told that no tenant is assigned.
- Tenants are created by the superadmin (Admin → Tenants). Every tenant has a color, shown as a dot
  next to its name.

## Dashboard

The Dashboard gives an overview of the state across all available tenants.

- **CPU, RAM and Disk (app)**, top right: the load of the server the application itself runs on. Disk is the
  fullest partition the application uses (system, data, logs, backup, database); hovering shows each one and
  how much is free on it. Network drives are not shown.
- **Equipment (status rows):** one row each for servers, network devices, UPS devices and NAS devices, with the
  number of devices per status (online, warning, offline). Clicking a number opens the list of those
  devices; the total stands next to the name (a click
  opens the whole list, hovering shows the breakdown by type).
- **Services:** the same kind of row for sites and services (chapter 15) and domains (chapter 16); shown when at least one is added.
- **Problems:** one list of all devices that are currently in warning or offline (servers, network
  devices, UPS, NAS, sites and services, domains), grouped by tenant, the most serious first, with the reason and how long it has
  lasted. The buttons above the list show only one kind. Clicking a row opens the list in that tenant,
  right at that device: the row lights up briefly, and a network device, UPS or NAS also expands.
  When there are more problems than fit, **Show all** extends the card downwards.
- **Hiding problems:** the X button removes a device from the list only for you. The device shows up
  again on the next status change.
- **Scheduled:** one list of everything that comes next in all tenants, by time: scripts, patching and tasks from the
  Calendar. The buttons above the list show only one kind. Scripts and patching also show the result of the last run, and
  above the list is the number of servers that wait for approval or need a restart.
  - A task that is not marked as done and whose time has passed stands at the top, in red. For a repeating task only the
    last occurrence counts. Personal tasks are visible only to the person who made them.
  - Clicking a script or patching opens that schedule, and clicking a task opens its day in the Calendar. Clicking the
    title opens the Calendar (when a kind is chosen, the list of schedules of that kind).
  - **Show all** extends the card down to the bottom of the screen (shown when there is more than fits).
- **Events:** the latest records from the Logs, always at the bottom of the screen. **Expand** raises the table over the whole page (back:
  **Collapse**, Esc or a click outside it); clicking a row shows the details. An executed script has a
  button for sending the report by email.
- States and numbers refresh by themselves as soon as something changes.
- The load of the Backplane server itself (CPU and RAM).

## Statuses

| Status | Meaning |
|---|---|
| **Online** | The device responds and everything is within limits |
| **Warning** | The device responds, but something is wrong: a server is over the CPU, RAM or disk threshold; a network device has port errors; a UPS is in a warning state; a NAS has a problem with a pool, a disk, usage or temperature. The reason is shown next to the status |
| **Offline** | The device does not respond, or logging in to it fails |
| **Unknown** | The device has just been added and has not been checked yet |

A status does not change at the first sign of a problem. A change is confirmed only when it repeats
in two consecutive checks, so that a short hiccup does not cause false alerts. That is why a device
going down shows in the application with a delay of one to two check intervals (30 s by default for
servers).

Every confirmed status change:
- is written to the logs
- is sent by email, in the tenant's summary email (see the chapter “Alerts, emails and logs”)
- can trigger an automation rule

## Working with lists

All lists have the same layout:

- The title and the number of items are at the top left. When a filter is on, the number reads
  “X of Y”.
- Filters, search and the add button are at the top right.
- Clicking a column header sorts the list; a second click reverses the order.
- The column width is changed by dragging the right edge of its header; a double click on the edge
  narrows it to the smallest width the content fits in. A column cannot be narrower than its widest
  content. Widths are remembered in the browser; the button with the columns icon (in the bar above
  the list or in the header of the last column) restores the defaults.
- Actions for each item are icons at the end of the row; a description shows when the pointer rests
  on the icon.
- On a tablet, swipe a wide table sideways; the action icons stay at the right edge.
- Deleting always asks for confirmation.
- Device state data refreshes by itself, without reloading the page.

## Keyboard

- **Enter** in a dialog accepts (the same as the main button), and **Esc** cancels. This also applies to delete confirmations.
- In a multi-line field Enter is a new line, and **Ctrl+Enter** accepts.
- **Esc** or a click outside closes an open menu. When the menu is in a dialog, the first Esc closes the menu and the second one the dialog.
