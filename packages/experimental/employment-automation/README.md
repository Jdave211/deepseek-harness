---
description: "Apply automation autonomy modes, full-send powers and run limits."
kind: "package-reference"
---

# @deepseek-ai/dsh-employment-automation

English | [中文](README.zh.md)

<a id="summary"></a>
## Summary

Settings → Apply automation stores how far Apply may run on its own: review before submit or full send. Full send powers stay separate opt-ins with caps: account creation, CAPTCHA spending, run cadence, applications per run, weekly cap, and CAPTCHA attempts per week. The policy is stored in the deployment profile; it grants no browser authority by itself. Model and provider keys remain in Models. The package adds no tool.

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

Open Settings → Apply automation in the Employment desktop app. Choose an autonomy mode, then decide whether full send may create accounts and solve CAPTCHAs within the budgets shown. The page saves each change through the profile settings document.

The values are policy, not permission: Apply still needs a connected model, a tool-capable model, and standing browser grants for the exact site origins it may use.

<a id="understand-the-implementation"></a>
<details>
<summary>Implementation internals</summary>

The Host entry declares a volatile Schemastery config so the settings service projects it. The browser half registers the `settings.section` page and writes fields through `configForms`. The scheduled runner and the Apply tool read the same namespace; this package intentionally contains no execution logic.

</details>

<a id="further-exploration"></a>
## Further Exploration

- [Employment](../../../employment/README.md)
- [Apply capabilities](../employment-apply/README.md)

<a id="model-experience"></a>
## Model Experience

None, as the package registers a settings policy and adds no tools or model context.

#### KV Cache effect

None.

## Known Limitations and Deferred Work

<a id="known-limitations-and-deferred-work"></a>

- This package stores policy only. The scheduled runner, answer backlog, application schema and tool enforcement land separately.
- A full-send mode does not create browser grants or model credentials.

<a id="dev-note"></a>
### Dev Note

<details>
<summary>Maintainer context</summary>

Config fields must remain volatile. The settings service excludes ordinary configuration, so a non-volatile field would make the page disappear.

</details>
