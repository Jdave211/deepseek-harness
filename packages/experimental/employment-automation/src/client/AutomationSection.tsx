/** Apply automation settings: autonomy, account creation, CAPTCHA and run limits. */
/* oxlint-disable react-perf/jsx-no-new-function-as-prop -- Settings handlers use the current draft. */
import { useId, useState } from 'react'
import { Checkbox, Input, SegmentedControl } from '@deepseek-ai/dsh-client-ui-primitives/client'
import type { ConfigFormSnapshot } from '@deepseek-ai/dsh-client-ui-settings/client'
import type { HostObservable, InjectFace, PropsLocale, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots/client'
import type { ApplyAutomationMode, ApplyAutomationSettings } from '../automation-settings.ts'
import { DEFAULT_APPLY_AUTOMATION } from '../automation-settings.ts'
import type { AutomationLocaleKey } from './locales.ts'
import css from './AutomationSection.module.css'

/** Settings page dependencies. */
export interface AutomationInjected {
  readonly hooks: { readonly automation: HostObservable<ConfigFormSnapshot<ApplyAutomationSettings>> }
  /** Write one field through the shared settings form. */
  readonly save: (field: keyof ApplyAutomationSettings, value: ApplyAutomationSettings[keyof ApplyAutomationSettings]) => Promise<boolean>
}

type Props = PropsRuntime<'settings.section'> & PropsLocale<'employment.automation'> & InjectFace<AutomationInjected>

/** Mode labels and their explanatory line. */
const MODE_COPY: Readonly<Record<ApplyAutomationMode, { label: 'automationReview' | 'automationFullSend'; hint: 'automationReviewHint' | 'automationFullSendHint' }>> = {
  review: { label: 'automationReview', hint: 'automationReviewHint' },
  'full-send': { label: 'automationFullSend', hint: 'automationFullSendHint' },
}

/**
 * Bind the shared settings hook and render the policy view.
 * @param props - locale seat, shared settings hook and write callback.
 */
export function AutomationSection({ useAutomation, save, t }: Props) {
  const snapshot = useAutomation(value => value)
  const settings: ApplyAutomationSettings = { ...DEFAULT_APPLY_AUTOMATION, ...snapshot.value }
  return <AutomationSectionView settings={settings} save={save} t={t} />
}

/** Props for the pure policy view. */
interface AutomationViewProps {
  readonly settings: ApplyAutomationSettings
  readonly save: AutomationInjected['save']
  readonly t: (key: AutomationLocaleKey) => string
}

/**
 * Render the Apply automation policy from resolved settings.
 * @param props - current policy, write callback and locale seat.
 */
export function AutomationSectionView({ settings, save, t }: AutomationViewProps) {
  const id = useId()
  const [status, setStatus] = useState<'idle' | 'saved' | 'failed'>('idle')

  const update = <K extends keyof ApplyAutomationSettings>(field: K, value: ApplyAutomationSettings[K]): void => {
    setStatus('idle')
    void save(field, value).then((ok) => { setStatus(ok ? 'saved' : 'failed') })
  }

  return <section className={css.automation} aria-labelledby={`${id}-title`}>
    <header className={css.header}>
      <h2 id={`${id}-title`}>{t('automationTitle')}</h2>
      <p>{t('automationDescription')}</p>
    </header>
    <div className={css.mode}>
      <span className={css.label}>{t('automationMode')}</span>
      <SegmentedControl
        id={`${id}-mode`}
        value={settings.mode}
        label={t('automationMode')}
        options={(['review', 'full-send'] as const).map(mode => ({
          value: mode, label: t(MODE_COPY[mode].label),
        }))}
        onChange={(mode: ApplyAutomationMode) => { update('mode', mode) }}
      />
      <p className={css.hint}>{t(MODE_COPY[settings.mode].hint)}</p>
    </div>
    <div className={css.toggles}>
      <div className={css.toggle}>
        <Checkbox checked={settings.accountCreation} label={t('automationAccountCreation')}
          onChange={(checked) => { update('accountCreation', checked) }} />
        <p>{t('automationAccountCreationHint')}</p>
      </div>
      <div className={css.toggle}>
        <Checkbox checked={settings.captcha} label={t('automationCaptcha')}
          onChange={(checked) => { update('captcha', checked) }} />
        <p>{t('automationCaptchaHint')}</p>
      </div>
    </div>
    <div className={css.fields}>
      <label className={css.field}>{t('automationCadence')}
        <Input type="number" min={1} max={30} value={String(settings.cadenceDays)}
          onChange={(event) => { const value = Number(event.target.value); if (Number.isFinite(value)) update('cadenceDays', value) }} />
      </label>
      <label className={css.field}>{t('automationPerRun')}
        <Input type="number" min={1} max={10} value={String(settings.perRun)}
          onChange={(event) => { const value = Number(event.target.value); if (Number.isFinite(value)) update('perRun', value) }} />
      </label>
      <label className={css.field}>{t('automationWeeklyCap')}
        <Input type="number" min={1} max={50} value={String(settings.weeklyCap)}
          onChange={(event) => { const value = Number(event.target.value); if (Number.isFinite(value)) update('weeklyCap', value) }} />
      </label>
      <label className={css.field}>{t('automationCaptchaBudget')}
        <Input type="number" min={0} max={100} value={String(settings.captchaBudget)}
          onChange={(event) => { const value = Number(event.target.value); if (Number.isFinite(value)) update('captchaBudget', value) }} />
      </label>
    </div>
    <p className={css.privacy}>{t('automationPrivacy')}</p>
    {status === 'idle' ? null : <p role={status === 'failed' ? 'alert' : 'status'} className={status === 'failed' ? css.failure : css.saved}>
      {t(status === 'failed' ? 'automationSaveFailed' : 'automationSaved')}
    </p>}
  </section>
}
