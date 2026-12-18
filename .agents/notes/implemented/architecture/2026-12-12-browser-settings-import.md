# Agent Note: browser settings import and extension entry

Status: implemented

English | [中文](2026-12-12-browser-settings-import.zh.md)

## Problem

The Browser settings page only showed the current page origin and a link to Remote connection. The reference layout instead offers a per-browser import list, an extension entry, a switch for where links open, and an Advanced disclosure. Electron exposes no cross-browser import API, the in-app browser has no bookmark manager, and the product-openable extension surface is the unpacked `session.loadExtension` path rather than Chrome Web Store installation. A page that lists browsers but cannot import from them, or that reports an extension as installed when it is not, would be a dead control.

## Decision

Bookmark import is Desktop-only and copies destinations into an employment-owned store. The Electron main process scans `/Applications`, `/System/Applications`, and `~/Applications` for known Chromium-family bundle names plus Safari, reads each profile's `Bookmarks` JSON file or Safari's `Bookmarks.plist`, and keeps the HTTP(S) entries (title and URL) in `userData/employment/browser-bookmarks.json` through the atomic writer and one file lock. Chromium profile display names come from the browser's `Local State` `profile.info_cache`, which is why the page shows rows such as Dia Personal and Dia Startup rather than directory names. A second import of the same destinations reports them as skipped.

The renderer receives the sources through the `dshDesktop.bookmarks` preload bridge and the page lists them with their readable count. A profile whose file exists but cannot be read stays listed with a permission or read failure and a disabled Import action, because macOS denies Safari's file without Full Disk Access and an import button there could never succeed. Imported bookmarks are listed on the same page and open under the saved link preference.

The page reuses the durable `ui-chat` `linkOpening` field as the **Open links in employment** switch; selecting it writes the same preference the Chat link handler and the existing General row use. Ordinary Chat anchors already let Shift-click fall through to the native target, which is the behavior the switch's description states.

The extension entry opens `https://chromewebstore.google.com/` in the right Sidebar's browser when a Session can host that tab, otherwise in a new tab. The page states that in-app extension installation is unsupported, so **Add** never claims an installation. The Advanced disclosure contains the only real controls: the current origin, the existing Remote connection section, and read-only notes for site permissions, browsing data, and the cookie file.

## Alternatives considered

**Load bookmarks into the in-app browser's recent visits.** The start page keeps five entries as a launchpad, so a whole bookmark file would be truncated and would displace recent pages. A separate stored list keeps every imported destination and makes the result verifiable.

**Wait for a full bookmark manager before importing.** Electron offers no import API and the product has no bookmark surface; waiting would leave the reference's import section empty. Importing into an owned store gives the page a truthful action and leaves a manager free to adopt the same store later.

**Install extensions through `session.loadExtension`.** Store pages cannot install into Electron, and unpacked loading needs a directory picker plus per-partition persistence. The reference action is **Add**, so it opens the store and the page names the limitation instead of offering a second path with no persistence.

**Turn the origin row into a switch for the page origin.** The origin is a fact, not a preference; the page keeps it in Advanced.

## Consequences

The import reads only Chromium-family JSON bookmark files and Safari's plist. Firefox's `places.sqlite`, Arc's store, and extension-owned bookmarks are not imported, and Safari needs Full Disk Access. Imported destinations are a one-time copy, not a live sync with the source browser. The bookmark store is Desktop-local and is not part of the Host settings document, so a Web client has no import section content beyond the unavailable notice. Provider brand marks on the Providers page remain local presentation over the pinned `simple-icons` set, with near-black or neutral brand colors following the current label color.
