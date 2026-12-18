# ITventar (inventory for clients)

**Admin → ITventar** (superadmin only) creates and maintains ITventar for clients: every client has their own application and
database on the ITventar server, at `client.itventar.rs`.

## Connecting the server

Needed once, after installing on the ITventar server (`itventar/README.md`, the Docker section):

1. Run the command from the page on the ITventar server (`sudo itventar-ctl authorize …`). It creates the `itventar-sm` account,
   which can only run client management over SSH.
2. Enter the server address, then **Save and check**.

Server Manager must be able to reach ports **22** (SSH) and **443** (HTTPS) on the ITventar server. The server key is remembered at
the first connection; if it changes later, the connection stops. After reinstalling the server, open the settings and choose
**Remember the key again**.

## Clients

- **New client**: name, subdomain and administrator. If you choose a tenant, it is linked right away. The password is shown only
  once, together with the details for the NPM entry. The subdomain cannot be changed later.
- **Stop / Start**: the data stays.
- **Back up now**: in addition to the nightly backup, which runs on the ITventar server itself (3:10, 14 are kept).
- **Update to …**: shown when a new Server Manager version came with a newer ITventar. One click sends the version to the ITventar
  server and then upgrades all clients, one by one. The first error stops the rest.
- **Upgrade**: shown when a newer version is installed on the server. A backup is made first, and the previous version is restored
  if the upgrade fails. **Upgrade all** goes one by one and stops at the first error.
- **New password for the administrator**: applies to the administrator created with the client. For another user: `sudo itventar-ctl password <client> <user>`.
  It also resets two-step sign-in, so it helps when the administrator loses the phone.
- **Two-step sign-in**: the client's administrator sets it up at the first sign-in (a code from a phone app and 10 recovery codes).
  Others turn it on themselves, or the administrator requires it for everyone on the Users page. It does not affect inventory edited
  from Server Manager.
- **Wrong attempts**: after 5 from one address, the account is blocked from that address for 15 minutes; after 20, the whole address is.
  Others at the same address work normally until 20 is reached.
- **Archive**: the application is put away, and the data stays in the archive on the ITventar server. Restoring from a backup and
  permanent deletion are done only on that server (`itventar-ctl restore`, `purge`).

## Inventory of a linked tenant

The **Inventory** tab of a linked tenant works directly on the client's ITventar, with an “ITventar” label next to the title. There
is no copy: a change is visible on both sides right away, and the client sees your changes in the log marked “(Server Manager)”.
Operator permissions apply as before.

- A tenant that already has an inventory in Server Manager cannot be linked yet.
- If the client's ITventar is stopped, that tenant's inventory is not available; the rest of Server Manager works normally.
- **Unlink** deletes nothing in ITventar. The tenant's inventory in Server Manager is empty afterwards.

All actions on this page are logged.
