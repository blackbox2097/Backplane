ITventar keeps a list of your company's equipment: what you have, who has it and where it is. From it you issue handovers and returns, and it also holds phone numbers, spare parts, licenses and invoices. It runs in the browser, on a computer or a phone, with nothing to install.

The pictures show a made-up company.

## Signing in {#prijava}

You sign in with a username and password. Change the password you were given right away: click your name at the bottom left, then **Change password**.

ITventar signs you out after 2 hours of inactivity, and at the latest 12 hours after signing in. If you tick **Stay signed in** when signing in, it lasts 14 days. Use that only on your own computer or phone.

**Two-step sign-in** asks for a code from your phone in addition to the password. It is required for administrators; others can turn it on in the same menu.

1. Scan the QR code with an authenticator app: Google Authenticator, Microsoft Authenticator or Aegis.
2. Enter the six-digit code the app shows.
3. Save the 10 recovery codes. They are shown only then, and each works once, for when your phone is not at hand. Do not keep them together with your password.

![Left: scanning the QR code, right: recovery codes](prijava)

After five wrong attempts the account is blocked for 15 minutes.

## Finding your way around {#ekran}

Tabs are in two rows: choose a group at the top and a type of equipment below it. The number next to a name shows how many devices are in use; types with no devices are dimmed.

| Group | What is in it |
|---|---|
| Workplaces | Computers and monitors |
| Printing and scanning | Printers, scanners and multifunction devices |
| Infrastructure | Servers, network devices, NAS and UPS |
| Telephony | IP phones, mobile phones and phone numbers |

Spare parts, licenses, purchases, documents and write-offs have their own tabs in the top row.

![Main screen: filters and search at the top, then groups and types of equipment, then the device list](ekran)

- **Search** looks through all data at once: name, label number, model, serial number, notes. You can enter several words, for example `lenovo finance`.
- **Filters** narrow the list by status, type and location.
- **Clicking a row** opens details and history: who used the device, from when and until when.

![An open row: serial number, assignment history and buttons for handover, return and write-off](red)

| Status | Meaning |
|---|---|
| Assigned | A person uses it, or it stands in a certain place (reception, warehouse) |
| Free | Nobody has it, so it can be issued |
| In service | Currently being repaired |
| For write-off | Returned and waiting for the write-off to be confirmed; it is in the Write-off tab |
| Written off | The write-off is confirmed; the device is in the Write-off tab |

After an update, the **What's new** window opens once with the changes. To open it again, click your name at the bottom left, then **What's new**.

## Adding a device {#dodavanje}

A device is added in two steps. Click **Add device** and fill in the data you have; other fields can stay empty.

**ID** is the label number and is suggested automatically. For example, `261218LT-001` means: entered on 18.12.2026, laptop, first that day. Choose people, locations and departments from the list, or just type them in and they are added to it.

![First step: device data](dodaj1)

In the second step you choose the invoice: an existing one, a new one or **No invoice**. You can link an invoice later too. For several identical devices use **Save and add another**: the data stays and you change only the serial number.

![Second step: choosing the invoice](dodaj2)

The icons at the end of the row edit, copy and delete. Delete is only for wrong entries. A device you no longer use goes to **Write-off**, so that its history is kept.

## Handover and return {#revers}

A handover is issued when you give equipment to someone, and a return when they bring it back. The document changes the device status by itself and is recorded in the history.

Before the first document, click the building icon in the **Documents** tab and enter the company name, address and logo.

1. In the **Documents** tab click **New handover**.
2. Enter the user and tick one or more devices.
3. Click **Issue document**, then **Open PDF**. Print it and have it signed.

![New handover: user and devices](revers)

![A finished handover as a PDF](revers-pdf)

**New return** works the same way: choose the user, then the devices being returned. Both documents can also be issued from the list: click the device row, then **Issue handover** or **Return**.

A device held by one person must be returned before it can be issued to another. If you make a mistake, the red icon in the document list voids the document and restores the devices to their previous state.

## Write-off {#otpis}

A device is written off in two steps, so that nothing is written off by mistake. All written-off equipment is in the **Write-off** tab, not in the lists by type.

1. **Mark for write-off:** click the device row, then **Mark for write-off**, and enter a reason if you like. The device must be returned first. You can also choose this when issuing a return.
2. **Write off:** in the **Write-off** tab, under **For write-off**, open a row or tick several devices, then confirm and enter the date. The device moves to **Written off** and the license seats on it are released.

![Write-off tab: devices waiting for confirmation, with the reason and the Write off button](otpis)

Until the write-off is confirmed, **Return to free** brings the device back. For a device written off by mistake, first use **Return to “For write-off”**. The reason can be entered or corrected later by editing the device.

## Phones and numbers {#telefonija}

In the **Telephony** group, phones and phone numbers are kept separately. A phone number is assigned like a device: it has its own ID, status and history. When a person gets a new phone, the number stays assigned to them.

- **IP phones:** in addition to the model and serial number, enter the extension.
- **Mobile phones:** enter the IMEI as well.
- **Phone numbers:** only the number is required. You can add the operator, SIM card number, plan and contract end date.

A phone and a number can be issued on the same handover. ITventar does not send a reminder before a contract ends.

![Phone numbers: an open row with the SIM card and history](brojevi)

## Spare parts {#delovi}

Parts are tracked by quantity. The down arrow records stock in, the up arrow stock out. For stock out you can choose the device the part went into. If you enter a minimum, a quantity below it is marked yellow.

![Spare parts; a quantity below the minimum is yellow](delovi)

## Licenses {#licence}

For each license you see how many seats are used and when it expires or renews. The first icon in the row assigns the license to a person or a device. The key is hidden: click the eye to show it. Only users who can edit the inventory can do that, and every view is recorded in the activity log. ITventar does not send expiry reminders.

![Licenses and the number of seats used](licence)

## Purchases and invoices {#nabavke}

An invoice is stored once, as a PDF up to 5 MB, and everything bought with it is linked to it. Click a row to see the items. Link equipment you have already entered with the chain icon in the purchase row.

![A purchase with its invoice and items](nabavka)

You do not need to scan a paper invoice; photographing it with your phone is enough:

1. In a purchase on the computer, click **Scan with phone**. A QR code appears.
2. Point your phone camera at the code and open the link. No sign-in is needed on the phone.
3. Photograph the invoice on a darker surface with all four corners visible. If needed, drag the dots to the corners of the paper, then click **Next**. You can add more pages.
4. Click **Send**. The invoice appears in the purchase on the computer as a PDF; save the purchase.

![Left: the QR code on the computer, right: taking the photo on the phone](skeniranje)

The code is valid for 10 minutes and for one upload. If you are using ITventar on your phone, click **Photograph invoice** in the purchase. You can also drag a PDF or an image from the computer into the window.

## Excel {#excel}

The **Excel** button exports the open tab or the whole inventory. Written-off equipment is on a separate sheet. The exported file is a copy: changes in it do not change the inventory.

![The Excel button and the choice of what to export](excel)

If you already have an equipment list in Excel, send it to your IT support, who will import it for you.

## On your phone {#telefon}

Open the same address and sign in as on a computer. Instead of a table you get cards: the label ID is at the top, with the model, person and location below.

- **Details:** tap a card. It opens the data, history and buttons for handover, return, editing and deleting.
- **Filters:** the button next to search. Lists, Excel export and transfer to another company are there too.
- **Tabs:** swipe them or tap the arrow at the end of the row.
- **Adding:** the round button with a plus sign, bottom right. In the **Documents** tab there are handover and return buttons instead.
- **Menu:** the three lines at the top left. This guide is there too.

![On a phone: the list of cards, an open card and the Filters window](mobilni)

**On a tablet** you keep the table, with as many columns as fit the screen. Tap a row for the rest of its data and its buttons. **Filters** works as on a phone, and adding is next to it.

## Several companies {#firme}

If you manage several companies, each has its own inventory, lists and documents. Choose the company at the top of the screen. **All companies** shows the devices of all companies in one list, and a click opens the device in its company.

To move equipment, click **Transfer**, choose the company and tick the devices. Devices that are free or in service can be transferred. A “Transferred” record with the history and invoice stays in the old company. Spare parts and licenses are transferred with the two-arrow icon in their row.

![Transferring devices to another company](prenos)

## For administrators {#admin}

Only administrators see the **Administration** part of the menu, and this chapter.

**Users.** Create a separate account for each person. For each company choose **View**, **Edit** or **No access**. An administrator sees and edits everything. The **Two steps required for everyone** switch asks all users for a code from their phone. If someone loses their phone and recovery codes, first make sure that the request really comes from them, then click the shield icon in their row.

![A new user and access by company](korisnik)

**Companies.** Add a new company or turn off an old one. A company that is turned off is not shown in the inventory, but its data stays.

**Activity log** shows who changed what over the past year. Changes marked “(Backplane)” or “(Server Manager)” were made by your IT support.

## Common questions {#pitanja}

**I forgot my password.** Your company's administrator sets a new one on the Users page. If the administrator forgot theirs, contact your IT support.

**I do not have my phone with me.** On the code screen click **I do not have my phone, I have a recovery code** and enter one of the saved codes.

**The code from my phone is not accepted.** Check that automatic time is turned on on the phone, then wait for the next code.

**The same name was entered in two ways.** Open the lists (the icon next to search, or the Filters button on a phone) and merge them. All devices and history move to one name.

**I cannot see the button for adding or editing.** You only have view access. An administrator can give you edit access.

**A device has disappeared from the list.** It is usually in the **Write-off** tab or was transferred to another company. Type it into search: if it is in write-off, **Found in write-off** appears above the list. To see transferred devices, choose **Transferred** in the status filter.
