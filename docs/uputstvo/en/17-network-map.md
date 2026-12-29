# 17. Network map

The **Network map** page shows how devices are connected: which one is on which port, what works and what does not. Everyone can see the
map; scanning and changes need the “Managing network devices” permission.

## Scanning

**Scan** works only for the location that is open and always asks for confirmation. The network devices at that location are asked what they see on their ports. They
are only read, nothing is changed on them. The map is then built by itself, and the maps of other locations stay as they were. Scan again when something changes in
the network; it does not run on its own.

The first scan takes longer, because the devices at other locations are read once too. Without them it is not possible to tell what is behind what.

A normal scan keeps everything that was set by hand. In the confirmation a superadmin can choose **Force**: this deletes the manually changed links, manually added
devices, hidden and moved devices, the layout and the starting point of that map, and the map is built from scratch. Only groups stay. This cannot be undone.

If a device did not respond, or it is not known where it is connected, a yellow warning is shown above the map for 10 minutes after a scan. Clicking it opens the list.
Devices that are not on the map can always be added in Edit mode, with the **Device** button.

**Scanning a location again does not change its map by itself.** If something different is found, a yellow message above the map shows the number of changes. A click lists new links, links no longer found
and changed ports, and you choose **Accept all** or **Reject all**. VLANs are refreshed right away. An unmonitored device that you linked by hand stays where you put it: the scan no longer guesses its place.

## What is on the map

The map shows network devices, servers, NAS and UPS devices. Computers, phones and the rest are only a **number** in the corner of the device they
are connected to.

- **Every location has its own map**, by the Location field of the network device (chapter 3). Servers, NAS and UPS devices are on the map of the
  device they are connected to.
- **Another location** is one gray card with its name, and the device the link goes to is written below (only a number if there are more than two). The other side shows the same.
  Double-clicking it opens that map.
- **Internet** is a rounded light blue card. It is added with the **+ Device** button, type **Internet**.
- **The label on the edge of a card** is the port of that device.

| Mark | Meaning |
|---|---|
| Solid line | Confirmed link: the devices reported each other (LLDP) |
| Dashed line | Assumed link, worked out from MAC tables |
| Dotted line | Wireless link |
| Gray line | A link below 10 Gb/s; darker gray is below 1 Gb/s or an unknown speed |
| Blue, thicker line | A link of 10 Gb/s or faster |
| Pink line | DAC cable (entered by hand, because devices do not report it) |
| Purple line, dash-dot | VPN |
| Yellow line | Fiber; a thicker one is 10 Gb/s or faster |
| Orange line, port label with an exclamation mark | Warning on the port: errors or discarded packets |
| Name on the card | The full name; when it does not fit, without the beginning shared by most devices on the map (e.g. “Zemun”). The full name is always in the panel |
| Dashed frame | Unmonitored device |

**A port has only one link.** If several devices are seen on the same port, the map puts one on the port and the others behind it. When it is not possible to
tell which one is first, all of them go behind a **Shared port** card.

**Fiber** is drawn only when at least one of the two devices reports an optical module in the port. Some devices do not report it, so a plain line does not
necessarily mean copper. The exact speed and the device model are in the details that open on a click.

**Unmonitored switch?** means that several devices see each other, but nothing monitored is between them. The scan then assumes there is a switch.

## When a device goes down

A device that is down is **red**, and the devices behind it that cannot be reached because of it are **gray**. This shows where the cause is.

## Traffic

The dots moving along the lines are the real traffic, in both directions. The more traffic, the faster, denser and larger they are; they are **orange** when the link is loaded 70% or
more. A link without dots has no measurable traffic, or its port is not measured. The value is an average since the last measurement, and ports are measured about every 5 minutes.

Clicking a device shows the exact traffic to it (↓) and from it (↑). The **Traffic** button turns the animation off, and it is always off while editing.

## VLANs

The scan also reads which VLAN passes through which port. After the upgrade, scan every location once for the data to appear.

- **Follow a VLAN** above the map highlights the path of the selected VLAN and dims the rest. Solid green: it passes. Dashed green: assumed. Orange: the VLAN is allowed at one end of the link only,
  so it stops there. A click on it shows at which end.
- **An expanded device** shows its VLANs, and a click on a port shows that port's: **VLAN** is untagged, **Tagged** are the tagged ones. While a VLAN is followed, ports without it fade.
- **Clicking a line** shows what passes at both ends and what is allowed at one end only.
- A click on a VLAN number anywhere starts following it, and another click stops.

It is enough for one end of a link to know its VLANs, so they also show towards an access point, a server or a router that does not report them, and on that port
itself (e.g. a trunk on a MikroTik). Managed switches (e.g. Aruba, HPE, Allied Telesis) give
the exact list. MikroTik does not: with VLAN filtering only what is in its MAC table is seen, and with one bridge without filtering everything passes, so the path through it is an assumption.
With several bridges (e.g. every VLAN as an interface in its own bridge) it does not report which port is in which one. The VLAN of a port
is then worked out from MAC addresses: switches see the same addresses under the right VLAN. A port without traffic, or with addresses that do not agree, stays unknown. Behind a device that reports
nothing the link is pale, because it is not known. The state is from the last scan: after changing VLANs on a switch, scan again.

## Moving around the map

- The mouse wheel or the buttons in the corner change the zoom. Dragging an empty area moves the map.
- On larger maps a small overview appears in the bottom right corner when the whole map does not fit on the screen.
- **Search** looks by name and IP address, on all locations.
- Clicking a server, a NAS or an unmonitored device opens its details and highlights the path to the starting point. **Open in the list** leads to its page.
- **Clicking a monitored network device expands it** in the map itself. You see its front panel with the real port layout, and every line goes into its own port. The connected devices are arranged
  around it temporarily; the saved layout does not change. Esc, X or a click next to it brings the map back as it was, and clicking a connected device moves to that one.
- **Port colors:** green is active, gray is inactive, red is disabled on the device itself, and a yellow frame is a warning. A green port without a line is active, but the map does not know what is on
  it (e.g. a computer). Click a port for its state, speed, description, traffic and errors. While the device is offline, the port states are not shown.
- The icon next to X opens **details and all links**: past links, everything behind the device and **Open in the list**.
- The drawing comes from the model library (Device models). The model is recognized automatically, or from the Model field of the network device (e.g. `GWN7605`). For a device that is not in the library
  the layout is estimated.
- A link whose port is not known leaves from the right edge of the device.
- **Clicking a line** opens the link: speed, medium, traffic and the port at both ends. When several links share one line, first choose which one. The pencil opens the edit form.
- The arrow on the edge of a card collapses everything behind that device.

## Map as a PDF

**Download PDF** above the map creates a document you can give to a client or partner: the whole map of the open location on a white background, with the tenant and location name, date, ports and a legend.
Anyone who can see the map can download it.

- **Paper:** A4, A3 or **Fit to map**, where the page is as large as needed for the names to be readable. The application suggests the smallest paper on which the names are readable and warns when they will be small.
  The text stays sharp at any zoom and can be searched.
- You choose whether to show the **vendor and model**, the **IP addresses** and the **link names**. IP addresses are off every time the dialog opens.
- The layout is the same as on screen. Collapsed branches are expanded in the document. Device status, traffic and VLANs are left out.
- Device, group and port names and the cards of other locations are always included, so look at the document before sending it.

## Editing

Click **Edit**. Changes are saved right away, and **Undo** (Ctrl+Z) takes back the last move.

- **Moving:** drag a device. Shift and dragging over an empty area selects several devices, and Ctrl and click adds one more. **Select branch**
  selects a device and everything behind it.
- **Ports follow the layout:** when you drag a device above the one it is connected to, the link and the port labels move to the other edge. When they are at the same height, they move to the side.
- **Magnet** lines a device up with the others while you move it. The button turns it off, and it does not work while Alt is held.
- **Group:** click **Group**, then the devices you want together, then **Create group**. A colored background appears behind them. The name is entered in the panel and confirmed with **Save**. Clicking the background or the name opens that panel, and dragging it
  moves the whole group. A device can be in one group only.
- **One line for the whole group:** when a group holds end devices behind the same device, the line goes to the edge of the group if there are five or more of them, or
  if their port is not known (e.g. virtual machines). The group panel can switch to separate lines and back.
- **A device into an existing group:** select it, then choose the group in the **Group** field in its panel. For several at once: **Add or remove devices** in the group panel.
- **Device name:** click the name in the device panel. It changes everywhere in the application, not only on the map. For unmonitored devices that are not in Network devices it applies only to the map.
- **A frame** with a single line is made by the map when five or more end devices are behind the same device. Clicking the frame offers **Split** and
  **Turn into a group**. A split frame is brought back with **Put in a frame**, in the three-dot menu in the panel of the device they are behind.
- **Starting point** is the device the map starts from. The application picks it, and another one can be chosen. The layout is then arranged from scratch.
- **The circular arrow button** (Arrange again) brings back the automatic layout. Groups stay.

### Link names

A link can have a name that says what it is for, e.g. "Uplink to the server room" or "Cameras". Click the line, then **Add a name** (or the pencil, if there already is one). An empty field removes the name.

- The name is in a tab growing out of the line: to the side of a vertical line, above or below a horizontal one. Clicking the tab opens the link. When several cables connect the same two devices, the names spread out by themselves. Like the ports, names are hidden when the map is zoomed far out. It is also in the link and device details and in the PDF.
- When names need room, the cables spread out by themselves. A cable to a device at the side then moves to the side of the card, and if that is not enough, the card gets wider. The saved position does not change. If the next device is too close, the card cannot grow: move them apart.
- When several devices in a frame share one line, the link name is on the device card, next to the port.
- The name does not change the link: one found by scanning keeps following the scans, and the name stays. It belongs to the pair of devices, so it stays when the cable moves to another port. Deleting the link deletes the name.
- A link to an assumed switch can lose its name when that switch is recognised differently after a scan. Enter it as a device first.

### Cable group (LAG)

When two or more cables between the same two devices work as one link, e.g. a LAG, click one of them, then **Group cables (LAG)**. Select the cables and, if you want, enter a group name. A ring appears around them.

- Clicking the ring opens the list of cables in the group, and the pencil opens the edit form. **Ungroup** removes only the ring; the cables stay.
- A cable can be in one group. When only one cable is left in a group, the group disappears.
- The group is only a mark on the map: it is not read from the devices and nothing on them is changed. Only cables between the same two devices can be grouped.

### Links

- **Changing:** click a line. The device it leads to, the port, the medium (copper, DAC, fiber, wireless, VPN) and the speed can be changed. **Automatic** means that what the
  devices report applies. Once an assumed link is saved, it becomes confirmed.
- **New link:** hover over a device and drag the **+** to another device, or click **Add link** in the device details. A device can have any number of links, each on its own
  port, including several to the same device (e.g. two cables between two switches). Existing links stay.
- **Moving:** drag the **+** as for a new link and turn on **Move** in the form, so the old link is removed. Editing the existing link does the same.
- **A link between locations** (e.g. L3VPN): in **Add link** choose a device from the other location and **VPN** as the medium. Both devices stay on their own maps. A VPN does not take
  up the port, so the cable to the provider can stay on the same one. Traffic is shown only if the VPN has its own interface.
- **The port** is filled in by itself when the scan knows on which port the two devices see each other.
- **Deleting:** **Delete link** in the form. A deleted link does not come back after a new scan.
- **Restoring:** the panel of a device whose link you deleted or changed says where the scan found it. **Restore the scanned link** brings that back.
- **Manual changes** above the map is a list of everything that was changed. **Revert** undoes a change.

### Link history

A link that is no longer valid is kept for another 90 days: both devices, the ports, from when until when it was valid and why it is gone (deleted, port changed, device deleted, or the scan no longer sees it).

- **Link history** above the map is the list for the open location, with search by device and port. **All locations** shows the others too.
- **Past links** in the device panel shows only the links of that device. It appears when there are any.
- **Connect again** opens the link form with the old port. If the old device was replaced by a new one with the same IP address or name, that one is already chosen.

The history starts with this version, and earlier manual links are taken from the Logs. Virtual machines are not tracked.

### A device on the map

While editing, clicking a device opens its panel, where:

- **The pencil** next to the name changes the name, and for an unmonitored device from the list or added by hand it opens a form with the name, type and IP address.
- **Map** moves it to another location, only on the map. The location on the device itself does not change, and the link to it becomes an exit to that location.
- **Group** adds it to an existing group or takes it out (**No group**).
- **Type** (only for a device that the scan found and that is not monitored) changes the icon and the look, e.g. router or Internet.
- **Links:** all links of the device except those to the devices behind it. The pencil opens a link for changes, and **Add link** makes a new one. The devices **Behind it** are below, each with a pencil for its link.

The button with three dots opens the less common actions:

- **Starting point** and **Select branch** (see above).
- **Hide** removes the device from the map. The same can be done in the warning above the map, for devices whose place was not found.
- **This is a monitored device:** for a device that neighbors report under another name. Once you choose which one it is, only the monitored device stays on the map, with all the links.
- **Delete** (an unmonitored device from the list or added by hand).

Moving, hiding and recognizing are undone in **Manual changes**.

**Locations** (the place mark button next to the tabs): adding, renaming, ordering and deleting, the same as in Network devices (chapter 3). A new location gets an empty tab right away.

### Adding to Network devices

The scan also finds devices that are not monitored, such as switches and access points reported by their neighbors. They are on the map, but not in the list. **Add to Network devices**, above
the map, opens a list of such devices on the open map: choose which ones to add and correct the name and type if needed. For a single device the same button is in its panel.

Added devices are not monitored and get the location of this map. On the map they keep their place, group and links, and the next scan recognizes them. From then on the name changes everywhere.

### Devices the scan did not find

The **+ Device** button opens a form with two parts:

- **Not monitored:** a plain switch, internet, provider equipment and similar. Enter the name and type, and which device and port it is connected to. If the scan found
  other devices on that port, they move behind the new one by themselves.
  A router, switch or access point is also added to **Network devices**, with the status Not monitored. It works the other way too: a device entered there without monitoring is already on the map of its location.
- **Monitored:** servers, NAS and UPS devices that are monitored, but the scan did not find their place.

When the device list in the **Connected to** field is long, it has a search box at the top. It searches by name and location.

When the scan assumes a switch, select its card and click **Enter the device**: the real device takes that place, with all the links. A device added by hand has no
status, because it is not monitored.

A new scan does not touch manual changes, positions, groups and the starting point. A device that appears for the first time is placed next to the one it is connected to.

The map does not change the cabling in racks (chapter 10).
