# 13. Inventory

**Infrastructure → Inventory**: the company's equipment, who uses it and where it is. Every tenant has its own inventory. Anyone who sees the tenant can view it; changes require the **Managing
the inventory** permission.

## Equipment types

Every type has its own tab, with the number of devices in use. Written-off equipment is in a separate tab, **Write-off**. The tabs are in two rows: the group on top, and the types in it
below. **Workplaces** are computers and monitors, **Printing and scanning** printers, scanners and multifunction devices, and
**Infrastructure** servers, network devices, NAS and UPS. **Telephony** are IP phones, mobile phones and phone numbers. A group remembers the last type you opened, and types without devices are dimmed.

On a phone, devices are shown as cards: tap one to open its details and buttons. Swipe the tabs sideways; filters, import and export are behind
the **Filters** button, and the round button at the bottom right adds a new entry. On a tablet you keep the table, with as many columns as fit; tap a row for the rest of its data and its buttons.

| Tab | Code in the ID | Specific fields |
|---|---|---|
| **Computers** (laptop, desktop) | `LT`, `DT` | CPU, RAM, disk, OS |
| **Servers** | `SR` | CPU, RAM, disk, OS |
| **Monitors** | `MN` | screen size, resolution |
| **Printers** | `PR` | technology, color, paper size, toner |
| **Scanners** | `SC` | scanner type (flatbed, document scanner…), paper size |
| **Multifunction** | `MF` | same as printers |
| **UPS** | `UP` | power, battery type, battery replacement date |
| **NAS** | `NS` | drive bays, disks |
| **Network devices** (switch, router, firewall, access point, other) | `SW`, `RT`, `FW`, `AP`, `NT` | none, only the common ones |
| **IP phones** | `IP` | extension |
| **Mobile phones** | `MO` | IMEI |
| **Phone numbers** | `BR` | number, operator, SIM card number, plan, contract until |

A phone number is assigned like a device: it has a history and can go on a handover together with the phone. The number is required; when the
phone is replaced, the number stays with the same person. "Contract until" is only information and sends no warnings.

Common values are suggested for the resolution, technology, color, paper size and scanner type, but you can enter
anything. If a device was entered in the wrong tab, change its **Type** in the form. Fields the new type does not have
are cleared, and the existing ID stays.

## List

- Columns: ID, Assigned to, Status, Location (with the department below), Model and the fields specific to the type.
- Filters (they apply to all tabs): status, location, type for computers and network devices, and a search through all data (several words are allowed, e.g. `vostro
  finance`). If the device you are looking for is in write-off, **Found in write-off**
  appears above the list, with a link to it.
- **Clicking a row** opens the serial number, entry date, notes and the **assignment history**: who had the device
  and when. The history is kept permanently. “Unknown” means the data came from an import without a date.

## Statuses

| Status | Meaning |
|---|---|
| **Assigned** | has a user: a person or a place (weighbridge, gatehouse, laboratory…) |
| **Free** | has no user |
| **In service** | with or without a user |
| **For write-off** | returned, waiting for the write-off to be confirmed; in the Write-off tab |
| **Written off** | the write-off is confirmed; in the Write-off tab |

When a device becomes free, the assignment is closed and stays in the history. “For write-off” and “Written off” cannot be chosen in the form.

## Write-off

Writing off has two steps, and written-off equipment is not in the lists by type but in the **Write-off** tab, all types together.

1. **Mark for write-off** — a button in the open device row (click the row). The device has to be returned first; while it has a user, the
   button is off. A reason can be entered. “For write-off” can also be chosen when issuing a return.
2. **Write off** — in the **For write-off** sub-tab, in the open row, or above the list for all selected devices. The write-off date is recorded. License
   seats on that device are released.

**Return to free** brings the device back from the For write-off sub-tab to the equipment in use. A device written off by mistake goes one step
back with **Return to “For write-off”**; licenses then have to be assigned again by hand.

The reason can also be entered or corrected later, by editing the device (pencil), even when it is already written off.

A device in write-off cannot be assigned or transferred to another company, and its assignment history is kept. Devices written off before this
version are in the **Written off** sub-tab, without a date.

## Adding and editing

A new device is entered in **two steps**, and the same applies to licenses and incoming spare parts:

1. **Details** — **Next** checks everything right away, e.g. whether the ID is taken. Nothing is saved yet.
2. **Purchase** — one option must be chosen: **Existing purchase**, **New purchase** (with a PDF invoice) or **No invoice**.

**Save and add another** keeps the form open with the same details and purchase, and offers a new ID and an empty serial number,
for several identical devices from one invoice. Editing an existing device and importing from Excel do not have these steps.

- The **ID** is suggested automatically: entry date, type code and the next number for that day,
  e.g. `261216LT-001`. You can enter another one, but it must be unique within the tenant. Every company can have its
  own codes: the Lists button, then **ID codes** (up to 6 letters). A change applies to new IDs.
- The person, place, location and department are chosen from a list or typed in; a new name is added to the list.
- **Copy** opens a new device with the same configuration, without a user and serial number.
- **Delete** is for wrong entries. A device no longer in use goes to Write-off.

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

- **New handover:** choose a person or a place, the date and one or more devices. One handover can contain different types of equipment. Devices without a user are offered,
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

## Spare parts

The **Spare parts** tab tracks parts by quantity: name, category, manufacturer and part number, location and stock.

- The arrows in a row record **In** and **Out**. For Out you can choose the device the part was installed in; the part is
  then also listed in that device's open row, under “Installed parts”.
- **Stock count** (in the same form, the Change field) records the counted quantity when it differs from the records.
- Clicking a row shows all stock changes: date, quantity, device, notes and who entered it. Changes are not deleted; a
  mistake is corrected with the opposite change or a stock count.
- The **minimum** is optional. When it is set, a quantity below it is marked yellow, and the “Below minimum” button lists
  only those parts. An empty minimum means no warning. No email is sent.
- Enter a part tracked by serial number as a separate item with a quantity of 1.

- **Filters:** category, location and search. “Below minimum” is disabled while no part is below its minimum.

Spare parts are included in the Excel export and import, but not in handovers.

## Licenses

The **Licenses** tab keeps software records: name, manufacturer, vendor, number of seats, purchase and expiry dates, the key
and notes. There are no expiry warnings.

- **Renewal:** for a subscription choose Monthly or Yearly and enter a renewal date. The next date is calculated automatically,
  so such a license never appears as expired. When you cancel the subscription, choose “Not automatic” and enter the end date.
  An empty date on a license that does not renew means it is perpetual.
- **Assign** (the icon in a row) links a license to a device, a person or place, or both. One assignment takes one seat.
- The “Used / seats” column is red when there are more assignments than seats; assigning is not blocked, so the records can
  match the actual state.
- Clicking a row shows the assignments, including earlier ones. **X** releases a seat. A device's licenses are also listed in
  its open row.
- Deleting a device releases its seat. A confirmed write-off releases the seats too. On devices written off before this version the assignment stayed and is marked, so release it manually.
- The **key** is encrypted in the database. Only users with the Managing the inventory permission can see it, by clicking the
  eye icon, and every view is logged. Deleting the license permanently deletes the key.

Licenses can be exported to Excel but not imported, and they are not included in handovers.

## Purchases

The **Purchases** tab stores invoices: vendor, invoice number, date, notes and one PDF up to 5 MB. An invoice is stored once,
no matter how many items are on it.

- An item is linked to a purchase when it is added (the second step). For items already entered, click **Link items** in the
  purchase row. Only items not yet linked are offered, and with a search you can select all listed items at once (e.g. 20 identical monitors).
- The **No purchase** button in the equipment and license tabs lists what is not linked to any purchase.
- Clicking a row shows the linked items; **X** unlinks an item. The purchase is also shown in the open row of a device or license.
- **Paper invoices** are photographed with a phone; the application crops and straightens the paper and makes a PDF. Several pages go into one PDF:
  - on a computer: **Scan with phone**, then point the phone camera at the QR code. No login is needed on the phone, and the PDF appears in the form by
    itself. The code is valid for 10 minutes and one upload, and the phone must be able to open the application's address (same network or VPN).
  - on a phone: **Photograph invoice**.
- A PDF or an image (JPG, PNG) can also be dragged into the window. The eye icon opens the invoice before saving.
- The same PDF cannot be saved with two purchases, nor the same invoice number of one vendor in the same year.
- Only users with the Managing the inventory permission can open an invoice, because it contains prices.
- Deleting a purchase also deletes the invoice; the items stay in the inventory.

Invoices are stored in the database, so they are included in every backup. The total size is shown at the top of the tab.

## Excel

**Export** (the **Excel** button) offers two options:

- **This tab only** — what is currently shown, according to the filters and the search.
- **Entire inventory** — everything in one file, one sheet per tab: equipment, spare parts, licenses, purchases and documents.
  Filters do not apply, so written-off devices are included, on their own sheet.

In the Licenses tab a superadmin (an administrator in ITventar) also has **Licenses with keys**. It requires a confirmation and the
password of their account, and the export is recorded in the logs. Other exports contain no keys. While the inventory is empty, the
export gives empty tables to fill in. The file has:

- **one sheet per type** (Computers, Monitors…) — one device per row, with drop-down lists. The hidden last column “Key” links the row to the
  device and should not be changed.
- **Spare parts** — one part per row, with the current quantity and the same hidden key.
- **Licenses, Purchases, Documents** — for reading only; the import skips them.
- **Lists** — the names used by the drop-down lists.

**Import** exists only in Backplane; a client in ITventar can only export. It reads an exported or filled-in file (including exports from the earlier version, with one sheet), as well as the old computer list (columns “Ime Prezime / Lokacija”,
“ID Računara”…). It first shows a preview; nothing is saved until you confirm:

- **New**, **Change** (the old and the new value), **Unchanged** and **Error**. A row without a tick is skipped.
- Yellow warnings mark rows to check: no ID, an unusual ID, not certain who uses the device…
- The type is taken from the sheet name, so do not rename the sheets. On the Computers and Network devices sheets it is in the “Type” column.
- An empty cell clears the value. A column missing from the file changes nothing. A device missing from the file
  stays.
- **Spare parts:** the quantity of a new part is its starting stock. If it differs for an existing part, a **Stock count** is
  recorded, so the history shows who changed the stock and when. An empty quantity changes nothing. For a stocktake, export the
  table, enter the counted quantities and import it back; if there were any moves in the meantime, make a new export first.
- A device is recognized by its key, then by its ID. The ID may be changed in an exported file.

In the old list, combined data is split automatically: “slobodan” in the name becomes the status and the name next
to it the earlier user; “Centrala Finansije” becomes a location and a department; red rows become Written off.
