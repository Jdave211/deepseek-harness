---
description: "Versioned shared memory for Career Harness Apply and Outbound work"
kind: "package-reference"
---

# @deepseek-ai/dsh-employment-memory

English | [中文](README.zh.md)

<a id="summary"></a>
## Summary

Apply and Outbound share one durable store of candidate facts, employers, exact roles, job-description revisions and artifacts. Facts are immutable versions: a correction appends a version and marks the earlier one superseded, so a draft or submission keeps the values it used. Model-facing tools assemble bounded context, search and propose facts, and save exact roles; Interview reads the same records only through a read-only selector.

<a id="table-of-contents"></a>
## Table of Contents

- [Use this package](#use-this-package)
- [Understand the implementation](#understand-the-implementation)
- [Further Exploration](#further-exploration)
- [Model Experience](#model-experience)
- [Known Limitations and Deferred Work](#known-limitations-and-deferred-work)
- [Dev Note](#dev-note)

<a id="use-this-package"></a>
## Use this package

The [Employment bundle](../../bundle/employment/README.md) mounts `@deepseek-ai/dsh-employment-memory/store` once at composition level and the tool plugin inside the Apply and Outbound presets. The Interview store builds its read-only selector from this package's exported selector type; no Interview row mounts the tool plugin.

<a id="understand-the-implementation"></a>
## Understand the implementation

<details>
<summary>Implementation internals</summary>

The `employment_memory` domain owns candidate identity, facts, companies, roles, earlier role revisions and artifacts. A fact record carries its logical identity, monotonic version, category, statement, trust status, source quality, evidence, optional employer or role scope, confidentiality label, observation time and supersession links. The answer bank enters as an `answer_bank` assertion with `unverified` quality; it is not silently promoted to confirmed experience.

`memory_context` selects a bounded set of current facts for one task and exact role, truncates the job description to the configured budget, reports how many eligible facts were omitted, and hashes the admitted content and revisions. Its result is the log of what entered the request; replay reads that result rather than today's records. `memory_fact` searches, reads, proposes, or records confirmed intake. Proposals are always `unconfirmed` and `model_derived`, and a proposal cannot replace a confirmed fact. `record_answer` verifies either the call ID and verbatim quote from a logged `ask_user_question` answer or, when callId is omitted, a verbatim quote from a logged user message before storing a user-confirmed fact; supplying an existing proposal id confirms or corrects that fact. `record_document` stores a fact quoted from a user-supplied resume or artifact. `MemoryCore.confirmFact` remains the internal trusted confirmation path and is not a model tool. A new assertion becomes a distinct logical fact; a correction passes the existing fact id, so two independent statements with the same key remain visible as a conflict. `MemoryCore.confirmFact` is the trusted confirmation path and is not a model tool. `memory_role` matches only an exact requisition or canonical URL, and a changed description appends a role revision instead of rewriting the earlier one. `MemoryCore.artifactStaleness` compares an artifact's bound fact versions with current facts.

The Interview selector returns only current standard-confidentiality facts inside a preparation scope. It has no write method, excludes private facts, and cannot reach Interview-owned records because those live in a different domain. Main context assembly never calls the selector.

</details>

<a id="further-exploration"></a>
## Further Exploration

- [Employment](../../bundle/employment/README.md)
- [Interview preparation](../employment-interview/README.md#understand-the-implementation)
- [Storage domains](../../storage/storage-domain/README.md)

<a id="model-experience"></a>
## Model Experience

### Tool calls and results

#### What the model sees

`memory_context` returns `{ manifest }` with the selected fact versions, exact role and description hash, company revision, omitted count and content hash. `memory_fact` returns current facts, one version plus its history, or a new unconfirmed proposal. `memory_role` returns the saved role or its earlier revisions. Results omit credentials and private values are never labeled as shareable.

#### Token effect

Each call contributes its JSON result to the request and Session log. `maxContextFacts`, `maxJdChars` and `maxSearchResults` bound the returned payload; the manifest reports facts left out by the fact bound.

#### KV Cache effect

Tool definitions are stable for a preset. Results append history; a correction changes later manifest content and therefore any request prefix built from it.

## Known Limitations and Deferred Work

<a id="known-limitations-and-deferred-work"></a>

- Corrections are serialized per logical fact within one Host process, so concurrent writers cannot allocate the same version. A crash between the new-version write and the supersede write can still leave two versions looking current, and readers resolve the highest version. A second process writing the same domain is unsupported; mixed-record atomic mutation is deferred to the action-transaction work.
- Retrieval is lexical over key and statement. No embedding index exists until retrieval evaluations justify one.
- A new assertion with an existing key is a new logical fact, not an implicit correction; evidence review must choose which statement to confirm.
- Model-derived proposals never enter default context or Interview selection. `memory_fact search` can still return them when a caller asks explicitly, and `includeDerived` admits them as hypotheses.
- Contacts, messages, action history and application records remain in their owning packages; this store references them by identity rather than duplicating them.
- `MemoryCore.confirmFact` remains a service method outside the model tool catalog; model tools confirm only through `record_answer` with a logged user quote or `record_document` with a document quote.
- `artifactStaleness` is a service query; no Apply or resume consumer rejects a stale artifact yet.

<a id="dev-note"></a>
### Dev Note

<details>
<summary>Maintainer context</summary>

Keep the Interview selector read-only. A future practiced-story promotion needs its own trusted confirmation that creates a new candidate assertion with evidence; it must not reuse this package's tool catalog.

</details>
