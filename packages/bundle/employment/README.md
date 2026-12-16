---
description: "Show employment-specific identity in the existing desktop and conversation layout."
kind: "package-bundle"
---

# @deepseek-ai/dsh-employment

English | [中文](README.zh.md)

## Summary

Employment opens the original desktop with Apply, Outbound, and Interviewing sessions. The source launcher adds this private bundle after the base and Web layers. Stock account onboarding, vendor billing prompts, recommendations, and hosted vendor routes are disabled. Apply and Outbound share one versioned main-memory store mounted at composition level; each preset keeps its own instructions and capability manifest. A Host action store owns reservations, budgets, dispatch leases and reconciliation. Interviewing mounts a separate preparation service and a read-only selector over main memory. The deployment bundle stays out of the primary Plugins catalogue through `listedByDefault: false`; advanced package management remains available.

## Table of Contents

- [Use this package](#use-this-package)
- [Understand the implementation](#understand-the-implementation)
- [Further Exploration](#further-exploration)
- [Model Experience](#model-experience)
- [Known Limitations and Deferred Work](#known-limitations-and-deferred-work)
- [Dev Note](#dev-note)

<a id="use-this-package"></a>
## Use this package

Apply and Outbound mount direct PDF/DOCX/text readers and immediately available Office render/convert tools. Supplied paths and current-chat attachments can be read without opening Plugins; Apply can stage a PDF with `resume_import` before tailoring. Interviewing retains its separate imported-context access and uses the Meet pre-join screen for both new and idle existing Sessions.

Run `pnpm run start:employment` after building from the repository root. The launcher adds this source-only bundle to its isolated desktop profile and preserves user patches. See the [deployment guide](../../../employment/README.md) for prerequisites and state paths. This private package has no registry installation promise.

<a id="understand-the-implementation"></a>
## Understand the implementation

<details>
<summary>Implementation internals — click to expand</summary>

The [patch](cordis.patch.yml) inserts three durable agent presets, configures the existing session partitions, supplies the Employment identity, and disables vendor-specific rows. Later user profile patches can override it. Apply and Outbound mount the shared main-memory tools and their own `employment-policy` manifest; Interviewing mounts only the interview preparation tools and an interviewing manifest. The composition-level `employment-memory-store`, `employment-actions-store`, `employment-apply-journal`, `employment-outbound-store`, `employment-outbound-recovery`, `employment-notifications` and `employment-interview-store` rows open one domain each, own recovery wakeups or deliver user notifications for the process. The Employment desktop deployment adds this bundle after the Web app bundle, which supplies the `schedule` service used by Apply and Outbound recovery wakeups. The [launcher helper](../../../employment/deployment.mjs) backs up a previous generated home layer before migrating to bundle composition.
</details>

<a id="further-exploration"></a>
## Further Exploration

- [Deployment guide](../../../employment/README.md) — launch and state paths.
- [Tool sourcing](../../../employment/tools/STACK.md) — connection states and next engineering phase.
- [Identity](../../client/ui-employment/README.md) — existing UI slots.

<a id="model-experience"></a>
## Model Experience

Indirectly, through the inserted agent-preset and tool packages. The presets share an employment persona grounded in confirmed candidate facts and exact role identities.

#### KV Cache effect

The shared persona changes the request prefix; each inserted tool package owns its schemas and results.

## Known Limitations and Deferred Work

<a id="known-limitations-and-deferred-work"></a>

- Model providers require independent configuration in Models.
- Main memory covers candidate facts, employers, exact roles and artifacts. The action store owns reservations, budgets, leases, reconciliation and durable Schedule recovery wakeups; applying the weekly and per-run dispatch quotas to every future action kind remains open.
- Contacts, messages, action receipts and application lifecycle still live in their owning packages.
- Interview preparation persists scopes and imports; practice sessions and rubric results remain in the existing conversation and recording library.
- Installed connection plugins require each user's authorization. A connected account is not standing action authority.
- The source development app is verified; release packaging, signing, update feeds, and distribution remain separate work.

<a id="dev-note"></a>
### Dev Note

<details>
<summary>Working context for maintainers — click to expand</summary>

None.

</details>
