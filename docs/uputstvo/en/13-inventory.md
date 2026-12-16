# 13. Inventory

**Infrastructure → Inventory**: the company's computers (laptop, desktop, server), who uses them and where they
are. Every tenant has its own inventory. Anyone who sees the tenant can view it; changes require the **Managing
the inventory** permission.

## List

- Columns: ID, Assigned to, Status, Location (with the department below), Model (with the type below),
  Configuration (processor, RAM, disk) and OS.
- Filters: status, type, location and a search through all data (several words are allowed, e.g. `vostro
  finance`). Retired devices are hidden until you choose them in the status filter.
- **Clicking a row** opens the serial number, entry date, notes and the **assignment history**: who had the device
  and when. The history is kept permanently. “Unknown” means the data came from an import without a date.

## Statuses

| Status | Meaning |
|---|---|
| **Assigned** | has a user: a person or a place (weighbridge, gatehouse, laboratory…) |
| **Free** | has no user |
| **In service** | with or without a user |
| **Retired** | no longer used, has no user |

When a device becomes free or retired, the assignment is closed and stays in the history.

## Adding and editing

- The **ID** is suggested automatically: entry date, type (`LT`, `DT`, `SR`) and the next number for that day,
  e.g. `261216LT-001`. You can enter another one, but it must be unique within the tenant.
- The person, place, location and department are chosen from a list or typed in; a new name is added to the list.
- **Copy** opens a new device with the same configuration, without a user and serial number.
- **Delete** is for wrong entries. Mark a device no longer in use as Retired.

## Lists

The button next to the search opens the lists of people, places, locations and departments. People are only a
list and are not application accounts. **Merge** moves all devices and history to another item, e.g. when the same
name was entered in two ways. A person can also be merged with a place. An item in use cannot be deleted.

## Excel

**Export** saves the listed devices (according to the filters). While the inventory is empty, the same button gives
an empty table to fill in. The file has two sheets:

- **Inventory** — one device per row, with drop-down lists. The hidden last column “Key” links the row to the
  device and should not be changed.
- **Lists** — the names used by the drop-down lists.

**Import** reads an exported or filled-in file, as well as the old computer list (columns “Ime Prezime / Lokacija”,
“ID Računara”…). It first shows a preview; nothing is saved until you confirm:

- **New**, **Change** (the old and the new value), **Unchanged** and **Error**. A row without a tick is skipped.
- Yellow warnings mark rows to check: no ID, an unusual ID, not certain who uses the device…
- An empty cell clears the value. A column missing from the file changes nothing. A device missing from the file
  stays.
- A device is recognized by its key, then by its ID. The ID may be changed in an exported file.

In the old list, combined data is split automatically: “slobodan” in the name becomes the status and the name next
to it the earlier user; “Centrala Finansije” becomes a location and a department; red rows become Retired.
