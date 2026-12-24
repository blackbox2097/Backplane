# 17. Network map

The **Network map** page shows how devices are connected: which one is on which port, what works and what does not. Everyone can see the
map; scanning and changes need the “Managing network devices” permission.

## Scanning

**Scan** asks all monitored network devices what they see on their ports. Devices are only read, nothing is changed on them.
The map is then built by itself. Scan again when something changes in the network; it does not run on its own.

If a device did not respond, or it is not known where it is connected, a yellow warning is shown above the map. Clicking it opens the list.

## What is on the map

The map shows network devices, servers, NAS and UPS devices. Computers, phones and the rest are only a **number** in the corner of the device they
are connected to.

- **Every location has its own map**, by the Location field of the network device (chapter 3). Servers, NAS and UPS devices are on the map of the
  device they are connected to.
- A link to another location is a card with its name. Double-clicking it opens that map.
- **The label on the edge of a card** is the port of that device.

| Mark | Meaning |
|---|---|
| Solid line | Confirmed link: the devices reported each other (LLDP) |
| Dashed line | Assumed link, worked out from MAC tables |
| Dotted line | Wireless link |
| Gray line | A link below 10 Gb/s; darker gray is below 1 Gb/s or an unknown speed |
| Blue, thicker line | A link of 10 Gb/s or faster |
| Double line | Fiber |
| Yellow line | Warning on the port: errors or discarded packets |
| Dashed frame | Unmonitored device |

**A port has only one link.** If several devices are seen on the same port, the map puts one on the port and the others behind it. When it is not possible to
tell which one is first, all of them go behind a **Shared port** card.

**Fiber** is drawn only when at least one of the two devices reports an optical module in the port. Some devices do not report it, so a plain line does not
necessarily mean copper. The exact speed and the device model are in the details that open on a click.

**Unmonitored switch?** means that several devices see each other, but nothing monitored is between them. The scan then assumes there is a switch.

## When a device goes down

A device that is down is **red**, and the devices behind it that cannot be reached because of it are **gray**. This shows where the cause is.

## Moving around the map

- The mouse wheel or the buttons in the corner change the zoom. Dragging an empty area moves the map.
- **Search** looks by name and IP address, on all locations.
- Clicking a device opens its details and highlights the path to the starting point. **Open in the list** leads to its page.
- The arrow on the edge of a card collapses everything behind that device.

## Editing

Click **Edit**. Changes are saved right away, and **Undo** (Ctrl+Z) takes back the last move.

- **Moving:** drag a device. Shift and dragging over an empty area selects several devices, and Ctrl and click adds one more. **Select branch**
  selects a device and everything behind it.
- **Magnet** lines a device up with the others while you move it. The button turns it off, and it does not work while Alt is held.
- **Group:** select two or more devices and click **Group**. A colored background appears behind them. Clicking it opens the name and color, and dragging it
  moves the whole group. A device can be in one group only.
- **Starting point** is the device the map starts from. The application picks it, and another one can be chosen. The layout is then arranged from scratch.
- **The circular arrow button** (Arrange again) brings back the automatic layout. Groups stay.

### Links

- **Changing:** click a line. The device it leads to, the port, the medium (copper, fiber, wireless) and the speed can be changed. **Automatic** means that what the
  devices report applies. Once an assumed link is saved, it becomes confirmed.
- **New link or moving:** hover over a device and drag the **+** to another device. If the first one already has a link, the form offers to remove it. **Edit link** in the
  device details does the same.
- **Deleting:** **Delete link** in the form. A deleted link does not come back after a new scan.
- **Manual link changes** above the map is a list of everything that was changed. **Revert** undoes a change.

### Devices the scan did not find

**Add device** has two parts:

- **Not monitored:** a plain switch, internet, provider equipment and similar. Enter the name and type, and which device and port it is connected to. If the scan found
  other devices on that port, they move behind the new one by themselves.
- **Monitored:** servers, NAS and UPS devices that are monitored, but the scan did not find their place.

When the scan assumes a switch, select its card and click **Enter the device**: the real device takes that place, with all the links. A device added by hand has no
status, because it is not monitored.

A new scan does not touch manual changes, positions, groups and the starting point. A device that appears for the first time is placed next to the one it is connected to.

The map does not change the cabling in racks (chapter 10).
