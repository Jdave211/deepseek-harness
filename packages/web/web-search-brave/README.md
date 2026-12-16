---
description: "The Brave Search API provider for ctx.web: a direct, credential-referenced web search adapter with localized results and explicit incomplete-coverage reporting."
kind: "package-reference"
---

# @deepseek-ai/dsh-web-search-brave

English | [中文](README.zh.md)

## Summary

`dsh-web-search-brave` registers the `brave-search` search provider on [`ctx.web`](../web/README.md) using the Brave Search API. Each search is one direct HTTPS GET, billed to the Brave subscription token; no auxiliary model request is made. The token is resolved per operation from a credential reference (`BRAVE_SEARCH_API_KEY` by default), so live key rotation works without writing secrets into profile YAML. The provider appears in the [Web search and fetch settings page](../../client/ui-settings-web-search/README.md) under **Brave Search**, and `web_search` withholds itself for a request when the selected provider cannot authenticate.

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

The [base composition](../../bundle/base/cordis.patch.yml) mounts the row beside the DeepSeek search providers. Select **Brave Search** in **Plugins > Web search and fetch > Web search provider** to pin `web.searchProvider: brave-search`; leave **Automatic** to keep the DeepSeek route preference. The row is also available in the Employment composition with the settings page enabled.

Set the subscription token in the credentials store or launching environment as `BRAVE_SEARCH_API_KEY` (or point `apiKeyEnv` at another reference). Never put the token literal in a profile. A missing or malformed credential is reported as a structured `WebError` before any network request.

```yaml
- name: '@deepseek-ai/dsh-web-search-brave'
  config:
    apiKeyEnv: BRAVE_SEARCH_API_KEY
    count: 10
    safesearch: moderate
```

| Field | Default | Meaning |
|---|---|---|
| `apiKeyEnv` | `BRAVE_SEARCH_API_KEY` | Credential reference holding the Brave Search subscription token |
| `baseURL` | `https://api.search.brave.com/res/v1` | API base; `/web/search` is appended; invalid URLs or embedded credentials make the provider unavailable |
| `count` | `10` | Requested results per search, 1 through 20; a smaller `maxResults` wins |
| `safesearch` | `moderate` | Safe-search filter: `off`, `moderate`, or `strict` |

<a id="understand-the-implementation"></a>
## Understand the implementation

<details>
<summary>Implementation internals — click to expand</summary>

The plugin reads live Config references at each operation and registers one `WebSearchProvider` with id `brave-search`, title `Brave Search`, and an eight-locale picker description. `ready()` checks credential presence only and never makes a network call; `available()` checks the endpoint and count without reading the key. Each search sends `q`, bounded `count`, and `safesearch` query parameters plus the `X-Subscription-Token` header, follows no redirects, honors the caller's abort signal, and maps `web.results[]` (`url`, optional `title`, `description` as `snippet`, and `page_age` as `publishedAt`) into the seam's `WebSearchSource` shape while deduplicating URLs. Malformed payloads, HTTP failures, and transport failures throw `WebError` with `WEB_PROVIDER_ERROR`; cancellation throws `WEB_ABORTED`; missing credentials throw `WEB_PROVIDER_CREDENTIAL_MISSING`. Multi-query `web_search` calls keep successful siblings and report failed query text in `incomplete` so sourcing coverage remains visibly incomplete.

</details>

<a id="further-exploration"></a>
## Further Exploration

- [Web package map](../README.md)
- [dsh-web](../web/README.md) — provider selection, readiness and errors
- [dsh-tool-web](../tool-web/README.md) — model-facing search/fetch tools
- [dsh-web-search-deepseek](../web-search-deepseek/README.md) — the DeepSeek route-preferred search provider
- [Web search and fetch settings](../../client/ui-settings-web-search/README.md)

<a id="model-experience"></a>
## Model Experience

Indirectly, through `dsh-tool-web`: search results become the model-visible source list, and partial multi-query failures add an explicit incomplete-coverage note while preserving successful sources. Provider registration adds no context of its own.

#### KV Cache effect

None; results append after the reusable request prefix.

## Known Limitations and Deferred Work

<a id="known-limitations-and-deferred-work"></a>

- Brave Search API billing, rate limits, and regional availability follow the user's Brave subscription; live-account validation is external.
- `web_search` requests carry only query text, a result bound, and the provider's configured safe-search/result-count settings; recency, site filters, and localization parameters are not exposed yet.
- Brave returns no model-facing summary answer through this adapter; sources and snippets are returned.
- Multi-query partial failures are surfaced inside one tool result as `incomplete`; the generic web seam does not yet expose provider health or per-source failure counts.

<a id="dev-note"></a>
### Dev Note

<details>
<summary>Maintaining context</summary>

The provider uses only the native `fetch` transport and the credential-reference helpers; no Brave SDK dependency is needed.

</details>
