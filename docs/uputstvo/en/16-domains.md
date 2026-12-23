# 16. Domains

The page **Services → Domains** watches what is easy to forget: when a domain registration expires and whether its DNS and mail records
are in order. Adding and editing requires the “Managing sites and services” permission.

## Where the list comes from

Domains are not entered twice. The list is built from **Sites and services** (chapter 15): `https://www.firma.rs` and `mail.firma.rs`
give one domain, `firma.rs`. IP addresses and internal names are skipped. When the last service of a domain is deleted, the domain
disappears too, together with whatever was entered for it.

- **Add domain** is only for a domain that has no site or service in the list, e.g. one used only for mail.
- For a **domain that is not yours** (e.g. you monitor a provider's site), turn off **Monitor this domain** when editing it. There are
  then no checks and no notifications.

## Registration expiry

The registrar, expiry date and status are read once a day from the registry. A warning arrives **30, 14, 7 and 1 day ahead**, and when
the registration expires. When the domain is renewed, a confirmation with the new date arrives. The date is also shown in the Calendar.

Some registries (e.g. for `.eu` and `.de`) do not publish the expiry date. The list then says **no date**, and the date is entered by
hand when editing the domain. The warnings work the same.

## Mail records

Records are checked every hour, always through public DNS. The colour shows the state; clicking the row shows the explanation and the
record itself.

| Record | Purpose | Red or yellow when |
|---|---|---|
| **MX** | Where mail for the domain is delivered | – (without an MX record the domain receives no mail, so everything is grey) |
| **SPF** | Who may send mail on behalf of the domain | missing, more than one, allows everyone, needs more than 10 DNS queries, or has no strict ending |
| **DKIM** | Mail signature | there is no key for the entered selector |
| **DMARC** | What the recipient does with forged mail | missing, invalid, or `p=none` (monitoring only) |

DKIM cannot be found from the domain alone: the **selector** is needed too. The application tries the usual ones (Microsoft 365, Google
and others). If it finds none, the dot is grey, and the selector can be entered when editing the domain.

Bad mail records are shown only here: they send no email and do not change the domain's status.

## Changes

If someone changes the name servers, MX, SPF, DMARC or registrar, an email arrives with the old and the new value. A change is reported
only once a second check confirms it, about 10 minutes later, so that a short DNS glitch does not raise a false alarm. The list of
changes is in the domain's details.

## Who gets the notifications

By default the tenant's alert recipients, according to the **Domains** switches in **Alerts** (chapter 9). One or more addresses can be
entered in **Send notifications to another email**: notifications for that domain then go **only** to them.

Domain events can also start a rule in Automation (chapter 8).

## Statuses

| Status | Meaning |
|---|---|
| **OK** | The domain exists and does not expire soon |
| **Expires soon** | At most 30 days until the registration expires |
| **Problem** | The registration has expired or the domain does not exist |
| **Waiting for check** | No answer has been received yet |

If the registration keeps saying “The WHOIS server does not respond”, the firewall probably does not let the application server out on
**port 43**.
