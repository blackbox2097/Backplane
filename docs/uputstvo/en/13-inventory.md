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

- The list and the documents refresh by themselves when someone else changes something.
- **If someone else saves the same device while your form is open**, the form tells you right away, shows what changed and loads the new
  values, while keeping your changes. Check them and save again.

## Lists

The button next to the search opens the lists of people, places, locations and departments. People are only a
list and are not application accounts. **Merge** moves all devices and history to another item, e.g. when the same
name was entered in two ways. A person can also be merged with a place. An item in use cannot be deleted.

## Handover and return

The **Documents** tab shows all issued documents. The building button opens the **company details** (name, address,
logo and document language); they are entered once per tenant and apply to new documents.

- **New handover:** choose a person or a place, the date and one or more devices. Devices without a user are offered,
  as well as those already assigned to that person (e.g. from an import), so a handover can also be issued later. The
  devices become Assigned. Location and department are optional; an empty field keeps what is set on the device.
- **New return:** choose the user, then the devices being returned. After the return they are Free or In service.
- The same is available from the device list: click a row, then **Issue handover** or **Return**.
- A device held by another person must be returned first.
- The **number** is the document date and the sequence number for that day (`261216-1`), shared by handovers and returns.
- The **PDF** opens from the list or from the device history. Its content stays as it was when issued, even if the
  device or the company details change later.
- **Void** (the red icon) returns the devices to their state before the document. The document stays listed as void and
  its number is not used again. If a device was changed afterwards, the newer document has to be voided first.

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
