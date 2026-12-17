---
description: "Apply automation autonomy modes, full-send powers and run limits."
kind: "package-reference"
---

# @deepseek-ai/dsh-employment-automation

English | [中文](README.zh.md)

<a id="summary"></a>
## Summary

Preferences → Apply automation stores Apply autonomy; Plugins → Apply capabilities manages hidden values, grants and imported resumes. Full send submits without approval, enables account creation and CAPTCHA solving, and arms one recurring schedule task; turning it off returns to review and deletes the task. Limits rows set cadence, per-run cap, weekly cap, CAPTCHA attempts, solver (disabled by default, 2Captcha or optional local endpoint), weekly USD spend cap, per-attempt price and price source/version. Solving stays disabled without the solver and pricing basis. The policy grants no browser authority; model keys remain in Models. The package adds no tool.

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

Open Settings → Preferences → Apply automation in the Employment desktop app. Switch Full send on to submit without approval; while it is on, the account and CAPTCHA rows are fixed on and the limits below still apply. Choose the CAPTCHA solver and enter its weekly spend cap, per-attempt price and price source/version before enabling automatic solving; leave them unset for manual completion. Switch it off to review each application, and choose the powers yourself. The page saves each change through the profile settings document.

Full send keeps one recurring task in the Automation tasks page, delivered to a new Apply Session every few days. Switching back to review deletes that task; a schedule you created yourself is never touched.

The values are policy, not permission: Apply still needs a connected model, a tool-capable model, and standing browser grants for the exact site origins it may use.

<a id="understand-the-implementation"></a>
## Understand the implementation

<details>
<summary>Implementation internals</summary>

The Host entry declares a volatile Schemastery config so the settings service projects it. The browser half registers the `settings.general.group` Preferences group and writes fields through `configForms`; it also registers the Plugins page's Apply capabilities section and mounts the `apply` Remote that publishes stored application records to the pipeline. Because this package owns one top-level entry, those browser registrations load at startup even though the Apply tools themselves run inside each Session's preset. On every start and every save, the Host reconciles one managed schedule task: the `employment_automation` domain records the task identity and the policy signature, so an unchanged policy writes nothing and a changed limit rewrites the stored instruction. Full send targets a fresh Session with the `apply` preset. The instruction carries the limits as prose and names only Apply tools admitted by the Apply capability manifest, covering sourcing, account state, fit, resume tailoring, form drafts, submission and reconciliation; the Apply tools own the answer bank and application records. When the Employment notification service is mounted, observing a new delivery receipt for the managed task emits one deduplicated `scheduled_run_delivered` notification linking the Schedule task and its target Session, including after a restart.

</details>

<a id="further-exploration"></a>
## Further Exploration

- [Employment](../../../employment/README.md)
- [Apply capabilities](../employment-apply/README.md)

<a id="model-experience"></a>
## Model Experience

### Scheduled run instruction

#### What the model sees

Full send delivers one instruction per occurrence to a new Apply Session started with the `apply` preset. It names the current per-run and weekly limits, states that account creation is available and that CAPTCHA solving requires a configured solver plus pricing basis within the saved attempt and spend budgets (otherwise manual completion), names only tools admitted by the Apply capability manifest, and keeps the rule that an unknown answer marks only its own blocked draft and joins the backlog returned by `apply_answers`.

#### Token effect

Each occurrence adds the instruction as one user message in a new Session; rewriting a limit on the settings page replaces the stored instruction that later occurrences carry.

#### KV Cache effect

None; the instruction is one user message per Session and adds no reusable request prefix.

## Known Limitations and Deferred Work

<a id="known-limitations-and-deferred-work"></a>

- This package states the limits in the run instruction and publishes them as the `applyPolicy` service; the Apply tools derive weekly, per-run and CAPTCHA attempt/spend budgets from it and the action ledger enforces them atomically at dispatch before provider or page spend. Weekly submission, CAPTCHA attempt and CAPTCHA spend budgets use UTC Monday-to-Sunday weeks, and per-run caps are keyed to the executing Session. A composition without the automation policy leaves dispatch budgets uncapped. Grants, postings and answers belong to the Apply packages.
- Runs happen only while the Host is running, and only when a model and the needed browser grants are available.
- One managed task exists per Host. Switching to review deletes it; a task you created yourself is left alone.
- A full-send mode does not create browser grants or model credentials.

<a id="dev-note"></a>
### Dev Note

<details>
<summary>Maintainer context</summary>

Config fields must remain volatile. The settings service excludes ordinary configuration, so a non-volatile field would make the page disappear.

</details>
