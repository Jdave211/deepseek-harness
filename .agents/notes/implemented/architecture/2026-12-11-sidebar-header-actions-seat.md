# Agent Note: Sidebar header actions seat

Status: implemented

English | [中文](2026-12-11-sidebar-header-actions-seat.zh.md)

## Problem

The employment deployment wants one top row in the sidebar: the product name and the session controls together, as chat applications present them. The brand row belongs to `ui-sidebar`, while the search field, view options and add action belong to `ui-workspace`'s section, which renders below the New Session action and the pipeline card. The two rows could not merge without either moving the brand into the section or duplicating the controls.

## Decision

**The sidebar exposes a trailing header actions seat in its brand row.** A persistent-rail deployment renders `<div data-sidebar-header-actions>` after the brand identity; the seat stays mounted while the column is expanded and is hidden while collapsed, so its occupants keep their identity across rail transitions.

**`ui-workspace` renders its section header controls through that seat when it exists.** The section still owns search state, focus, dismissal, view options and the add flow; it renders the controls inline when no seat is present and portals them into the seat when one is. The portal carries the existing controls, including the add flow's anchored picker, without copying state.

**The section keeps its label.** With the controls portalled, the section header renders only its `Sessions` or `Workspaces` label; the brand wordmark is hidden while the search field is expanded so the field takes the row.

## Verification

The live desktop window shows one header row: the wordmark, then search, view options and add; expanding search replaces the wordmark with a full-width field and collapsing restores it. The sidebar and workspace suites keep the inline fallback covered, including the add button's identity across rail layout changes and the search expansion, dismissal and spacing-motion behavior. The full GUI suite and documentation gates pass.

## Alternatives considered

**Lift search, view and add state into a store and split a header component out of the section.** Rejected because the section's search depends on focus refs, outside-click dismissal, the rail-expansion handshake and a debounced Host request; splitting that state would touch the whole browser for a presentation change.

**Duplicate the controls in the brand row.** Rejected because two search fields and two add flows would diverge in state and focus behavior.

**Move the brand into the section header.** Rejected because the brand slots belong to the shell, and non-rail deployments would lose their independent header.

## Consequences

The seat is a cross-package DOM anchor rather than a slot, because the section, not an independent plugin, contributes the controls. A deployment without the seat keeps the original inline header, and a future slot-based header would replace the portal without changing the section's state ownership.
