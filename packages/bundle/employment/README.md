---
description: "Show employment-specific identity in the existing desktop and conversation layout."
kind: "package-bundle"
---

# @deepseek-ai/dsh-employment

English | [中文](README.zh.md)

## Summary

Employment opens the original desktop with Apply, Outbound, and Interviewing sessions. The source launcher adds this private bundle after the base and Web layers. Stock account onboarding, vendor billing prompts, recommendations, and hosted vendor routes are disabled. The domain workflow engine is separate work.

## Table of Contents

- [Use this package](#use-this-package)
- [Understand the implementation](#understand-the-implementation)
- [Further Exploration](#further-exploration)
- [Model Experience](#model-experience)
- [Known Limitations and Deferred Work](#known-limitations-and-deferred-work)
- [Dev Note](#dev-note)

<a id="use-this-package"></a>
## Use this package

Run `pnpm run start:employment` after building from the repository root. The launcher adds this source-only bundle to its isolated desktop profile and preserves user patches. See the [deployment guide](../../../employment/README.md) for prerequisites and state paths. This private package has no registry installation promise.

<a id="understand-the-implementation"></a>
## Understand the implementation

<details>
<summary>Implementation internals — click to expand</summary>

The [patch](cordis.patch.yml) inserts three durable agent presets, configures the existing session partitions, supplies the Employment identity, and disables vendor-specific rows. Later user profile patches can override it. The [launcher helper](../../../employment/deployment.mjs) backs up a previous generated home layer before migrating to bundle composition.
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
- The full domain task/fact engine remains separate work. Installed connection plugins require each user’s authorization.
- The source development app is verified; release packaging, signing, update feeds, and distribution remain separate work.

<a id="dev-note"></a>
### Dev Note

<details>
<summary>Working context for maintainers — click to expand</summary>

None.

</details>
