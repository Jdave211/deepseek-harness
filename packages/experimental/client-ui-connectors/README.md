---
description: "Provide a unified Plugins catalogue with official integrations and credential-backed custom MCP connections."
kind: "package-bundle"
---

# @deepseek-ai/dsh-client-ui-connectors

English | [中文](README.zh.md)

## Summary

Enable Connectors to make the Plugins page a searchable catalogue with an installed-tools sidebar, integrations grouped by documents/tracking, contacts/outreach, research/portfolio, interviews/scheduling, with bundled brand logos. Built-in configuration and package management stay behind **Advanced plugin settings**. Connection forms and installed package details use the existing manager actions; the main catalogue has no Plugins/Connectors tab split.

## Table of Contents

- [Use this package](#use-this-package)
- [Understand the implementation](#understand-the-implementation)
- [Further Exploration](#further-exploration)
- [Model Experience](#model-experience)
- [Known Limitations and Deferred Work](#known-limitations-and-deferred-work)
- [Dev Note](#dev-note)

-----

<a id="use-this-package"></a>
## Use this package

Firecrawl opens its official hosted OAuth connection. After account authorization, its MCP tools support web search and scraping plus the published `jobs_search`, `people_company_search` and `people_company_enrich` operations. Availability, coverage, rate limits and credits depend on Firecrawl and the connected account. The integration stores no account token in chat or in an endpoint URL.

Connection templates include Google Workspace (Drive, Docs, Sheets and Contacts), Microsoft 365 (Outlook, Calendar, OneDrive and Excel), read-only GitHub, Hunter email lookup/verification and Calendly availability/scheduling links. Google uses pinned `workspace-mcp` through uvx and requires the application’s one-time Google OAuth client registration. Microsoft uses the pinned Softeria adapter through npx and device-code sign-in. Hosted services use their vendor endpoints; GitHub requires an access token, while Hunter and Calendly use OAuth. Saving a template is not account connection or task authority: enable it, complete account consent, then verify the connection. Sheets range reads, updates and row appends are available for requested tracker synchronization; no unattended bidirectional sync runs automatically.

Open **Plugins** and switch on **Connectors** under **Experimental plugins**. Alternatively, add `@deepseek-ai/dsh-client-ui-connectors` to `dsh.profile.bundles` in the target [profile](../../boot/app-boot/README.md#profiles)'s `package.json`. The Connectors tab then appears beside Installed; switching the bundle off removes the tab.

Each integration has its brand mark, name and description. Catalogue and installed-rail marks share one artwork treatment: balanced sizing, transparent vector marks where available, rounded app artwork and theme-aware monochrome symbols. The add action opens the shared install confirmation for a missing bundle; an installed entry opens its package settings. Bundle activation and account connection remain separate steps. The catalogue never labels a saved configuration as a verified connection.

The catalogue lists saved custom servers alongside installed plugins when the profile runs the [MCP manager](../../mcp/mcp-manager/README.md), the configuration editor and credentials. A saved entry is configured, not necessarily authenticated or connected; open its details for connection state and testing.

Known integrations open guided setup from both the catalogue and installed sidebar. Vendor URLs, transport, command arguments and credential references are prefilled. OAuth integrations use the shared account controls; GitHub and Perplexity ask only for a key or access token. Native connector bundles install or enable from the same page and show their own account controls. **Advanced settings** opens an existing connection’s technical editor. **Add MCP server** remains available for custom integrations with no known setup. Feishu, WeCom and DingTalk are excluded, including installed entries. Vendor and artwork sources are listed in `THIRD_PARTY_NOTICES.md`.

Google Workspace keeps its one-time client registration in **Google app setup**. After saving it, users enter their Google email and choose **Sign in**. Microsoft 365 installs its pinned helper on **Enable** and exposes **Sign in** plus **Check account**. Its device code and provider page appear directly in the guided page. Existing custom transports, authentication modes or local commands are preserved and require **Advanced settings** rather than being silently overwritten.

**LinkedIn** opens a dedicated Unipile User MCP page. **Enable LinkedIn** saves the official `https://api.unipile.com/mcp` server with OAuth and `mcp:read mcp:write` scopes; **Connect** uses the shared authorization controls, credentials store and manager lifecycle. No developer API key is required. Users need a Unipile account with User MCP access to the intended LinkedIn accounts; the [vendor guide](https://developer.unipile.com/v2.0/docs/user-mcp) explains access grants and account linking through **My MCP accounts**. Unipile authorization alone does not link a LinkedIn account. **Test connection** checks available MCP tools, not LinkedIn account membership; ask the assistant to list connected LinkedIn accounts to verify that separately. The page supports sign-out, retry, re-enabling a disabled server and opening connection settings.

Known pinned Google and Microsoft helpers start only after the user chooses their guided setup action. A custom local command runs on this computer with the person’s permissions, outside the sandbox, so its technical editor asks for confirmation before one starts: when a local command is saved, unless its server is switched off, and when a local command's switch is turned on. A save must leave a server that is switched on running: when its row does not start with the saved config, the Host restores the profile patch and reports the reason. A server that is switched off is saved without being started, so anything the MCP manager refuses in it shows when the server is switched on. A server that does not start after its switch is turned on stays switched on and shows the reason on its row and its page.

A saved server's page shows its account section, with **Connect**, **Sign out**, and **Retry**, while the server is on and uses OAuth. **Test connection** appears while the server is on; it runs the manager's probe of the saved row, so it waits until the form has no changes, and shows the tool count or the failure. When the server of an open page is removed elsewhere, or its row becomes one the form cannot read, a notice replaces the form and its unsaved changes, and the crumb returns to the tab's lists.

**Delete** on the page removes a row the profile patch adds, together with the server's OAuth grant and the secrets stored for it. A row another layer adds can be edited or switched off but not removed. An edit that drops OAuth removes the grant first, and every saved edit deletes the secrets the row no longer references. Neither a removal nor an edit deletes a secret another row still references, whether that row is on or off. The Host runs each save, removal, and switch as one operation that stops at the first refused step.

-----

<a id="understand-the-implementation"></a>
## Understand the implementation

<details>
<summary>Implementation internals — click to expand</summary>

The bundle patch inserts this package’s row. The Host entry provides `connectors`, and the browser entry contributes `plugins.catalogue`. `ConnectorsController` follows package availability through `pluginManager.listBundles`, Host changes and connection resets. Missing bundles install at the running release; installed entries open package details. The catalogue owns search and grouping, while the manager retains installation dialogs, recovery and advanced configuration.

The `integrationSignIn` Remote invokes only the pinned helpers’ fixed sign-in and account-check tools through the standard execution pipeline, outside model requests and Session history. It returns verified provider URLs, device codes and account state; it never forwards raw helper payloads or tokens. Only one request per provider runs at a time; concurrent requests are refused. Leaving the setup page or unloading the plugin cancels pending requests. The helper owns ongoing browser callbacks and expiry after issuing a sign-in link. Google verification uses a one-item Drive read and discards file details; Microsoft uses `verify-login`.

The browser entry mounts the generated `connectors` Remote and shares one `CustomServersController` between the catalogue and server editors. Server pages use `server:<row id>`; new forms use `new`, `new:apollo` or `new:perplexity`. The controller streams `watchServers` and sends writes with the accepted revision. Failed streams remain stopped until **Retry**. Disposal closes the stream before unmounting the Remote.

The Host service reads the rows from [`ctx.configEditor.configuration()`](../../boot/config-editor/README.md): every row whose module is `@deepseek-ai/dsh-mcp-manager/server`, with whether it is switched off, whether it runs or why it does not, whether the profile patch adds it, and its config as written when the form can read it. `watchServers` sends the list at subscription and again after each `app-boot/config-reload`, each `plugin-manager/changed`, and each change made through the service. The list's revision is a digest of the rows' ids, configs, and switches, and of which rows the profile patch adds. While the configuration editor, the plugin manager, credentials, or the MCP manager is absent, the service answers `{ available: false }` and the section renders nothing.

The Host service runs one change at a time. It refuses a stale revision with `connectors/conflict`, which the section reports before it reopens the stream, and answers the first refused step with `connectors/refused`. A save validates the draft with the form's own rules and with the row plugin's `Config`, removes a dropped OAuth grant, writes the row with the editor's `insert()` or `editRow()`, stores the secrets, and deletes the secrets the row stopped using. A refused write stores nothing, and the manager connects the written row again once a secret it references is stored. A removal removes the grant, calls the editor's `remove()`, and deletes the server's secrets. A switch calls `pluginManager.setPluginEnabled`, which writes it to the profile patch, and any answer other than `applied` is a refusal. The grant of a server that is on is removed with `mcpManager.signOut`. For a server that is off or did not start, the service deletes the record its `oauth.credentialKey` names from credentials, unless another server row names the same record or the name of a server the manager holds forms its key: a connector's server keeps its grant under `mcp-client/<name>`.

While the MCP account service and the configuration editor run, the Host service registers each OAuth server row that is on with `ctx.mcpAccounts` under the key `mcp:<name>`, with copy that names the server, and follows the same changes as the stream. Each such row renders the `connector.account` Factory of [`ui-connector-account`](../../client/ui-connector-account/README.md) in its `status` presentation, and its page renders the `section` presentation. Server names that differ only in case, `-`, or `_` would share a credential reference and are refused, as are header or environment names of one server that map to one reference. A save is also refused when two of its secret rows would store their values under one reference, when another row uses one of its own `MCP_<NAME>_` references, when its draft keeps a stored secret under a reference the saved row does not use, or when a header or environment row is named `__jsExpr`, which the Loader would evaluate as a `!!js` expression.

- [Bundle patch](cordis.patch.yml)
- [Host source](src/index.ts)
- [Browser source](src/client/index.ts)
- [Tests](tests/)

</details>

-----

<a id="further-exploration"></a>
## Further Exploration

- [Plugins page](../../client/ui-plugin-manager/README.md) — page tabs and the install dialog.
- [MCP manager](../../mcp/mcp-manager/README.md) — the server rows the custom section writes and the probe it runs.
- [Configuration editor](../../boot/config-editor/README.md) — the row operations that write the profile patch.
- [Plugin manager](../../boot/plugin-manager/README.md) — the switch of a row and how a profile applies it.
- [MCP accounts](../../mcp/mcp-account/README.md) — the account of a server that authorizes with OAuth.
- [Connector account surfaces](../../client/ui-connector-account/README.md) — the Factory that shows an account's section or status.

-----

<a id="model-experience"></a>
## Model Experience

Indirectly, through the connector bundles its Install adds, the custom MCP servers it saves: each connector owns its model-facing contributions, each enabled custom server contributes its tools through the MCP manager, and the catalogue adds no tools or prompt content.

#### KV Cache effect

The tab adds no model context. Installing a connector, or switching it on or off, changes later requests as that connector documents. Adding, switching, or removing a custom server changes the tools of later requests as the manager documents.

## Known Limitations and Deferred Work

<a id="known-limitations-and-deferred-work"></a>

- The list names only connectors that DSH releases; a new connector adds its package name, copy, and icon here. A row's title and description are this package's copy and must follow the connector's own display title; no check compares the two.
- Installed entries indicate configuration only; authentication and live connection state appear on their detail pages.
- Built-in plugin switches and account guidance remain available through advanced package details.
- Installing needs the connector package published at the running DSH version; a development build installs connectors with `dsh plugin add` instead.
- A custom server cannot share its name with a server that a loaded connector registers, because the manager refuses the second registration of a name: a save under that name is refused, and when such a connector loads beside an existing custom server, whichever of the two registers second does not start. Both would keep their OAuth grant under `mcp-client/<name>`.
- The section shows a row's config as written, so a secret that a composition file holds as a plain value, instead of a credential reference, appears in the form.
- A row whose config a home patch or a command-line overlay overrides cannot be saved, and a switch that such a layer decides does not change.
- In a profile without hot reload, a switch is saved to the profile patch and takes effect at the next start; the tab reports that and keeps showing the running state.
- A server's page keeps the values it opened with: when the row changes elsewhere while the page is open, a save replaces the fields the form edits with the page's values.
- When a change made outside the tab, such as a hand edit of the profile patch, introduces a row that does not start, the Host applies the change but sends no list, because `app-boot/config-reload` follows only a reload that introduces no failed row. An open tab shows the change with its next list.
- An OAuth server whose row names no credential key needs a name of lowercase letters, digits, and `-` that starts with a letter, because the name then forms the credential key of its grant.
- A local command runs on the Host with the person's permissions, outside the sandbox.

-----

<a id="dev-note"></a>
### Dev Note

<details>
<summary>Working context for maintainers — click to expand</summary>

None.

</details>
