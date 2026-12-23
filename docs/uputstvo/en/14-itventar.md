# ITventar (inventory for clients)

**Admin → ITventar** (superadmin only) creates and maintains ITventar for clients: every client has their own application and
database on the ITventar server, at `client.itventar.rs`.

## Connecting the server

Needed once, after installing on the ITventar server (`itventar/README.md`, the Docker section):

1. Run the command from the page on the ITventar server (`sudo itventar-ctl authorize …`). It creates the `itventar-sm` account,
   which can only run client management over SSH.
2. Enter the server address, then **Save and check**.

Backplane must be able to reach ports **22** (SSH) and **443** (HTTPS) on the ITventar server. The server key is remembered at
the first connection; if it changes later, the connection stops. After reinstalling the server, open the settings and choose
**Remember the key again**.

## Clients

- **New client**: name, subdomain and administrator. If you choose a tenant, it is linked right away. The password is shown only
  once, together with the details for the NPM entry. The subdomain cannot be changed later.
- **Stop / Start**: the data stays.
- **Backup now**: a copy of the client is stored in Backplane. It is also created automatically every night; see [Backup](11-administration.md#itventar-clients).
- **Update to …**: shown when a new Backplane version came with a newer ITventar. One click sends the version to the ITventar
  server and then upgrades all clients, one by one. The first error stops the rest.
- **Guide**: the client has it in the app, at the bottom of the menu above their name, in Serbian and English. It changes with the version, so there is no
  need to send it as a file. After the first login, a window suggests it and shows where it is.
- **What's new**: after an update, each of the client's users once gets a window with the changes and short instructions the next time they open
  the app. They can reopen it from their account menu.
- **Upgrade**: shown when a newer version is installed on the server. A backup is made first, and the previous version is restored
  if the upgrade fails. **Upgrade all** goes one by one and stops at the first error.
- **New password for the administrator**: applies to the administrator created with the client. For another user: `sudo itventar-ctl password <client> <user>`.
  It also resets two-step sign-in, so it helps when the administrator loses the phone.
- **Two-step sign-in**: the client's administrator sets it up at the first sign-in (a code from a phone app and 10 recovery codes).
  Others turn it on themselves, or the administrator requires it for everyone on the Users page. It does not affect inventory edited
  from Backplane.
- **Wrong attempts**: after 5 from one address, the account is blocked from that address for 15 minutes; after 20, the whole address is.
  Others at the same address work normally until 20 is reached.
- **Delete**: permanently deletes the client from the ITventar server (application, database and the backups there), after you type its name.
  A final backup is created first and stored in Backplane; if it fails, nothing is deleted. The client can be created again from it
  (Admin → Backup).
- **Companies**: the client's companies and the tenant that sees each one; see [Several companies](#several-companies).

## Inventory of a linked tenant

The **Inventory** tab of a linked tenant works directly on the client's ITventar, with an “ITventar connected” label next to the title. There
is no copy: a change is visible on both sides right away, and the client sees your changes in the log marked “(Backplane)”.
Operator permissions apply as before.

- If the client's ITventar is older than the version that comes with Backplane, a yellow warning is shown above the list. Until it is updated,
  some changes (e.g. new fields) may not be saved.
- If the client's ITventar is stopped, that tenant's inventory is not available; the rest of Backplane works normally.
- **Unlink** deletes nothing in ITventar. That tenant's inventory in Backplane is empty afterwards; if it was transferred and the original
  was not deleted, the original from the day of the transfer is shown again.

### Several companies

One tenant is linked to the whole client. When the client adds another company, it appears by itself in the company selector on the Inventory tab.

- **All companies** shows the devices of all companies in one list; a click opens the device in its company.
- **Transfer** moves free devices (and those in service), spare parts by quantity, and licenses without seats in use to another company of the
  same client. A "transferred" record stays in the old company, with the history, documents and invoice, and can no longer be changed; find it
  with the status filter. If the device returns later, the same record continues. If the asset ID is taken in the new company, a new one is
  assigned. Permission to make changes is needed in both.
- If a company has its own tenant, assign it there: Admin → ITventar → **Companies** → **Assign to another tenant**. Then only that tenant sees it.

For branches and warehouses of the same company use locations and departments; a separate company is for a different legal entity, with its own
header on the forms.

### Transferring an existing inventory

If the chosen tenant already has an inventory in Backplane, it is transferred automatically, both when linking and with a new client.

- Everything is transferred: devices, assignment history, handover and return forms, spare parts with stock changes, licenses with keys,
  purchases with invoices, lists, company details and type codes. The change log stays in Backplane's logs.
- The company in ITventar must be empty, and the client's ITventar at least 0.9.0. The transfer is confirmed only when the content matches on
  both sides; otherwise nothing is written and the tenant stays unlinked.
- The old copy stays in Backplane, hidden and locked for changes. It is shown below the client list, with the button **Delete the old
  copy**. It is deleted only after ITventar confirms that it received exactly that inventory.
- If you unlink and link the same tenant again, nothing is transferred twice.

All actions on this page are logged.
