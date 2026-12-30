# 19. Error logs

**Servers → Error logs** shows what Linux and Windows servers themselves recorded as a problem: disk and hardware errors, running out of memory, crashed services and programs, and failed logins. It is read every 5 minutes over
the same connection as monitoring, and nothing is installed on the server. The whole log stays on the server.

A full disk, high RAM or CPU, RAID, patching, websites and server outages are **not here**, because they are shown in their own places.

## The list

- **One row is one problem on one server.** Identical messages are merged, and the **Times** column says how many there were.
- **Urgent** (a failing disk, a damaged file system, a hardware error), **Important** (out of memory, a locked account, many failed logins), **Watch** (single crashes and everything unrecognized), **Noise** (known and harmless, in its own tab).
- The urgency comes from rules in Backplane, not from the level in the log. "Watch" becomes "Important" when it multiplies, e.g. 100 failed logins or 3 crashes of the same service since yesterday.
- Entries around server shutdown and startup do not raise a problem, except urgent ones.
- **Click a row** to see advice and the last five entries. The icon next to an entry opens the whole server log 2 minutes before and after; it is read from the server and not stored.

## What you can do

- **Seen** removes the "new" mark. **Resolved** moves the row to the Resolved tab, and if the problem happens again it returns marked "again". A row without repeats for 7 days moves to Resolved on its own.
- **Mute** and **Change urgency** apply to that server, to all servers of the tenant, or (superadmin only) to all tenants. A narrower rule takes precedence. Choose "Automatic" to return to the automatic rating.
- **Read now** reads all servers of the tenant immediately.
- **Reading by server** shows when each server was read and why it was not, and the switch turns reading off.

In the server list, the number of new urgent and important errors is shown next to the name. Click it to open the list for that server only.

Changes and viewing the whole log require the permission to manage servers; others with access to the tenant see the list.

## Good to know

- **Linux:** the user has to see the whole log: root, a saved sudo password or membership in the `systemd-journal` group. If not, Reading by server says so. A wrong sudo password is not tried again until you correct it or click "Read now".
- **Docker:** container errors are read on servers marked as a Docker host.
- **Windows:** System, Application and logs of other programs in the same part of Event Viewer are read, and from Security only failed logins, locked accounts and log clearing. Proxmox and ESXi are not supported yet.
- The first reading covers the last 24 hours. Entries are kept for 90 days after the last repeat.
- Passwords and tokens that Backplane recognizes in a message are replaced with `***` before they are stored.
