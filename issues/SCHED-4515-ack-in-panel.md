---
id: SCHED-4515
title: Ack moves from the row into an incident panel
status: done
plan: R2
---

Found in the step-1 recording at 00:32: the pointer was on Ack for INC-3068, a new incident landed on top,
the rows moved down one row, and the click acked INC-7309.

Product's decision: new incidents stay live at the top. Ack leaves the row: a row opens its incident panel
(`data-testid="incident-panel"`, naming the incident id), and Ack lives there (`data-testid="panel-ack"`).

Acceptance: rows have no `ack` button; clicking a row opens a panel that names that incident; the panel's
Ack acks exactly that incident and marks its row `acked`; a refresh never changes which incident the panel names.
