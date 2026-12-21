# 7. Scheduling

The **Operations → Scheduling** page brings together all jobs that run on a schedule. Every schedule
belongs to one category:

| Category | What it does | Required permission |
|---|---|---|
| **Scripts** | Runs a script from the library on the selected servers | Managing scripts (for “Run now”: Running scripts) |
| **Patching** | Checks for or applies updates | Managing servers |

## List

The columns are Name, Category, Schedule (in words), Status (Active / Paused), Next and Last run, and actions. The status
filter and search are at the top right, and the **Calendar** button opens the calendar of the selected tenant.

### Actions in the list

- **Run now** — works even when the schedule is paused
- **Pause / Activate** — a paused schedule does not run, but stays saved
- **Edit**, **Delete**
- **Copy** — opens the form for a new schedule with all the settings of the copied one (the name
  gets “(copy)”); nothing is saved until “Save” is clicked. Useful for the same rule with another
  schedule or other servers

## Calendar

The **Calendar** page in the main menu shows the schedules of all tenants you have access to, by month or week:

![Monthly calendar](../slike/en/calendar.png)

- in the monthly view each schedule is a square; when the pointer rests on a day, the names, times and outcomes are shown
- the color marks the tenant (changed in Admin → Tenants), and the icon the outcome or, for future runs, the type (script or
  patching)
- clicking a tenant above the calendar shows only that one; several can be selected
- **×N** means that the schedule runs N times that day; if there are more than 12, the weekly view shows it as one item above
  the hours
- a red border marks a collision on the same server (see “Collisions”)
- clicking a day opens its runs. There a schedule can be edited (**Edit schedule**) or run right away, and past runs show the
  result
- the **New** button at the top right offers a **Task** or a **Schedule**; both are also in the day panel, where the date is already
  filled in

### Tasks

A task is a plan for people, e.g. work at a client or replacing a disk. The application does not run it, it only shows it.

![A task in the day panel](../slike/en/calendar-day.png)

![The task form](../slike/en/task.png)

- **Tenant:** a task with a tenant is visible to everyone with access to that tenant. An **Only me** task is not visible to anyone
  else, not even a superadmin, and is not written to the Logs; in the calendar it is gray.
- **Time:** from–to (also past midnight) or **All day**, one or more days in a row. In the weekly view, all-day tasks are above the
  hours.
- **Repetition:** daily, weekly, monthly or yearly, every N, with or without an end date. If a month does not have that day (e.g. 31),
  its last day is used.
- **Done** can be set by anyone who sees the task, and it shows who did it. An unfinished task whose time has passed gets a red
  exclamation mark.
- **Edit** and **Delete** are for the author and a superadmin. For a repeating task you choose **Only this one** or **All
  occurrences**. “Only this one” turns it into a separate task. “All occurrences” also changes the past ones, and changing the date
  moves the whole series.
- **Reminder:** one or more, from the start of the task to a week before. For an all-day task it comes at 08:00. The author gets it,
  and for a task with a tenant other users who can see that tenant can be added. It comes by email and to the **bell** at the top
  left (top right on a phone), where a click opens that day in the calendar.
  - The address is entered in the user menu → **My email**; without it the reminder only comes to the bell. SMTP must be configured
    for emails.
  - No reminder is sent for a task that is done. If the application was not running, a late reminder comes at most an hour after
    the start.

  ![Reminders in the bell](../slike/en/reminders.png)

- If a task with a time overlaps with a scheduled script or installation at the same tenant, there is a yellow note, both in its form
  and in the scheduling form.

## New schedule

Scheduling or Calendar → **New schedule**:
- **Category** and **Name** — the name must be unique in the tenant.
- **Schedule** (see below).
- The category fields (see “Scripts” and “Patching”).
- **Active** — the schedule starts running right away.
- **Email notifications** for this schedule.

### Schedule

The schedule is chosen without writing a cron expression:

| Mode | Example |
|---|---|
| **Once** | 15.12. at 22:00 — after running, the schedule pauses itself |
| **Daily** | every day, on workdays or on weekends, at 02:00 |
| **Weekly** | on Mondays and Thursdays at 23:30 |
| **Monthly** | on the 1st of the month, or e.g. “second Wednesday”, “last Saturday” (months without that day are skipped) |
| **Every…** | every 15 minutes or every 2 hours |
| **Advanced (cron)** | a standard cron expression, e.g. `0 2 * * 6` (in cron, 0 is Sunday) |

Below the choice there is a sentence describing the schedule and the next three runs, so you can
check right away whether the schedule is right.

A missed run (e.g. the application was not running at that time) is not made up for later.

## Scripts

- The **Script** from the library and the **servers** it runs on.
- The script runs the same as when started manually (see the chapter “Scripts and execution”),
  including the maximum execution time.
- Email: **Send an alert if the execution fails** and/or **Always send a report**.

## Patching

- **What it does:**
  - **Check only** — changes nothing, only records the available updates
  - **Apply security updates**
  - **Apply all updates**
- **Scope:**
  - **All servers of the tenant** — all of them, including those added later
  - **Selected servers** — only the servers checked in the list. The selected servers are at the top of
    the list, numbered, and **the order is changed by dragging with the mouse**: it is the queue —
    the first N (Servers in parallel) start right away, the next one as soon as a slot frees up. For
    strictly one by one (e.g. DC1 first, and DC2 only after its restart), set Servers in parallel = 1.
- **Duration** — the longest time the schedule may run (maintenance window).
- **Servers in parallel** — how many servers are updated at the same time (2 by default; with
  selected servers available when at least two are selected).
- **Restart the server if needed** — only within the duration.
- Email: **Send an alert if something fails or is skipped** and/or **Always send a report**. After
  every run one summary email goes out for all servers.

### Rules

- Every schedule works on the servers written in it and does not affect the others. If several schedules cover the
  same server, all of them run, one after another, in the order they are scheduled. A run that has waited longer than
  its duration is skipped.
- When a server is deleted, it is removed from all schedules; a schedule for which it was the only server is deleted
  together with it.
- A server is excluded from all patching schedules with the switch **No automatic patching for this server**
  (Patching → server → Scheduled).
- A new apply does not start if less than 30 minutes remain until the end of the duration, and no
  restart is done after the duration has expired.
- On servers where applying is approved by a superadmin, a schedule that was not saved by a superadmin
  only checks for updates.
- The results are in **Patching → Runs** and in the calendar.

## Collisions

When two jobs overlap on the same server, the calendar marks them with a red border, and the scheduling form shows a yellow
warning while you are still choosing the time. It is only a warning; the schedule can be saved.

| Collision | What happens |
|---|---|
| Two scripts | they run at the same time |
| A script and patching that installs | whichever starts first runs, the other waits |
| Two patchings | they run one after another; in the calendar it is only a yellow note in the day panel, without a red border |
| A script that runs very often (every 30 min or more often) and patching | patching never gets to install; move the script or run it less often |

- “Check only” changes nothing, so its overlap with a script is not a collision.
- The duration is estimated from the last 10 runs. Until there are any, 10 minutes are assumed for a script or a check and 60 for
  installing.

### Who waits for whom

- **Patching waits for a script:** while a script runs on a server, patching of that server waits. If a script is scheduled for
  the server within the next 30 minutes, applying updates and the restart wait for it to pass.
- **A script waits for patching:** if installing, or the restart after it, is in progress on one of its servers when a scheduled
  script is due, the script waits up to 30 minutes. If it is still not finished, the script runs only on the free servers, and an
  email is sent for the others (according to the schedule's settings). **Run now** does not wait.

## Emails

Schedule emails go to the recipients from the **Alerts** page, each in the language chosen for that
recipient, and only if the tenant's email alerts are on (main switch).
