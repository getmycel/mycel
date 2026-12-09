---
title: "Yjs change detection must compare snapshots, not state vectors"
author: Mikko
date: 2026-12-09
branch: port/nsh-native
id: l-4904066f
scope: repo
status: active
src: agent
---

## Decided
Change detection for Yjs documents in the NSH app (ext/mycel-native workspace.rs `save`, `would_change`) compares `txn.snapshot()` (state vector and delete set), because a deletion moves only the delete set.

## Watch out
A yrs transaction that only deletes (a removed paragraph, a deleted page entry in the index) leaves the state vector unchanged, so comparing state vectors made such edits look like no change: they were never written and came back after a restart, and a deleting editor was not caught as a change.
