/** Apply automation settings: full send, its powers, and the run limits. */
/* oxlint-disable react-perf/jsx-no-new-function-as-prop -- Settings handlers use the current draft. */
import { useId, useState, type ChangeEvent } from 'react'
import { Input, Switch } from '@deepseek-ai/dsh-client-ui-primitives/client'
import type { ConfigFormSnapshot } from '@deepseek-ai/dsh-client-ui-settings/client'
import type { HostObservable, InjectFace, PropsLocale } from '@deepseek-ai/dsh-client-ui-slots/client'
import type { ApplyAutomationSettings } from '../automation-settings.ts'
import { DEFAULT_APPLY_AUTOMATION } from '../automation-settings.ts'
import type { AutomationLocaleKey } from './locales.ts'
import css from './AutomationSection.module.css'

/** Settings page dependencies. */
export interface AutomationInjected {
  readonly hooks: { readonly automation: HostObservable<ConfigFormSnapshot<ApplyAutomationSettings>> }
  /** Write one field through the shared settings form. */
  readonly save: (field: keyof ApplyAutomationSettings, value: ApplyAutomationSettings[keyof ApplyAutomationSettings]) => Promise<boolean>
}

type Props = PropsLocale<'employment.automation'> & InjectFace<AutomationInjected>

/** One numeric limit rendered as a titled row with a number field on the right. */
const LIMITS = [
  { field: 'cadenceDays', titleKey: 'automationCadence', hint: 'automationCadenceHint', min: 1, max: 30 },
  { field: 'perRun', titleKey: 'automationPerRun', hint: 'automationPerRunHint', min: 1, max: 10 },
  { field: 'weeklyCap', titleKey: 'automationWeeklyCap', hint: 'automationWeeklyCapHint', min: 1, max: 50 },
  { field: 'captchaBudget', titleKey: 'automationCaptchaBudget', hint: 'automationCaptchaBudgetHint', min: 0, max: 100 },
] as const satisfies readonly {
  field: 'cadenceDays' | 'perRun' | 'weeklyCap' | 'captchaBudget'
  titleKey: AutomationLocaleKey
  hint: AutomationLocaleKey
  min: number
  max: number
}[]

/**
 * Bind the shared settings hook and render the policy view.
 * @param props - locale seat, shared settings hook and write callback.
 */
export function AutomationSection({ useAutomation, save, t }: Props) {
  const snapshot = useAutomation(value => value)
  const settings: ApplyAutomationSettings = { ...DEFAULT_APPLY_AUTOMATION, ...snapshot.value }
  return <AutomationSectionView settings={settings} save={save} t={t} embedded />
}

/** Props for the pure policy view. */
interface AutomationViewProps {
  readonly settings: ApplyAutomationSettings
  readonly save: AutomationInjected['save']
  readonly t: (key: AutomationLocaleKey) => string
  /** Render inside the Preferences group card instead of as a settings page. */
  readonly embedded?: boolean
}

/**
 * Render the Apply automation policy from resolved settings.
 * @param props - current policy, write callback and locale seat.
 */
export function AutomationSectionView({ settings, save, t, embedded = false }: AutomationViewProps) {
  const id = useId()
  const [status, setStatus] = useState<'idle' | 'saved' | 'failed'>('idle')
  const fullSend = settings.mode === 'full-send'

  type Entry = readonly [keyof ApplyAutomationSettings, ApplyAutomationSettings[keyof ApplyAutomationSettings]]
  const commit = (entries: readonly Entry[]): void => {
    setStatus('idle')
    void (async () => {
      let ok = true
      for (const [field, value] of entries) ok = await save(field, value) && ok
      setStatus(ok ? 'saved' : 'failed')
    })()
  }

  const changeMode = (next: boolean): void => {
    // Full send takes every power with it; turning it off hands the powers back as choices.
    commit(next
      ? [['accountCreation', true], ['captcha', true], ['mode', 'full-send']]
      : [['mode', 'review']])
  }

  const changeNumber = (field: (typeof LIMITS)[number]['field'], min: number, max: number) =>
    (event: ChangeEvent<HTMLInputElement>): void => {
      const value = Number(event.target.value)
      if (!Number.isInteger(value) || value < min || value > max) return
      commit([[field, value]])
    }

  return <section className={`${css.section}${embedded ? ` ${css.embedded}` : ''}`} aria-labelledby={`${id}-title`}>
    {embedded ? null : <header className={css.header}>
      <h2 id={`${id}-title`} className={css.title}>{t('automationTitle')}</h2>
      <p className={css.subtitle}>{t('automationDescription')}</p>
    </header>}

    <section className={css.group} aria-labelledby={`${id}-permissions`}>
      <h3 id={`${id}-permissions`} className={css.groupTitle}>{t('automationPermissions')}</h3>
      <div className={css.card}>
        <div className={css.row}>
          <div className={css.rowText}>
            <div className={css.rowTitle}>{t('automationFullSend')}</div>
            <div className={css.rowDescription}>{t('automationFullSendHint')}</div>
          </div>
          <div className={css.rowControl}>
            <Switch checked={fullSend} label={t('automationFullSend')} onChange={changeMode} />
          </div>
        </div>
        <div className={css.row}>
          <div className={css.rowText}>
            <div className={css.rowTitle}>{t('automationAccountCreation')}</div>
            <div className={css.rowDescription}>
              {t('automationAccountCreationHint')}{fullSend ? ` ${t('automationForcedOn')}` : ''}
            </div>
          </div>
          <div className={css.rowControl}>
            <Switch checked={fullSend || settings.accountCreation} disabled={fullSend}
              label={t('automationAccountCreation')}
              onChange={(checked) => { commit([['accountCreation', checked]]) }} />
          </div>
        </div>
        <div className={css.row}>
          <div className={css.rowText}>
            <div className={css.rowTitle}>{t('automationCaptcha')}</div>
            <div className={css.rowDescription}>
              {t('automationCaptchaHint')}{fullSend ? ` ${t('automationForcedOn')}` : ''}
            </div>
          </div>
          <div className={css.rowControl}>
            <Switch checked={fullSend || settings.captcha} disabled={fullSend}
              label={t('automationCaptcha')}
              onChange={(checked) => { commit([['captcha', checked]]) }} />
          </div>
        </div>
      </div>
    </section>

    <section className={css.group} aria-labelledby={`${id}-limits`}>
      <h3 id={`${id}-limits`} className={css.groupTitle}>{t('automationLimits')}</h3>
      <div className={css.card}>
        {LIMITS.map(limit => (
          <div key={limit.field} className={css.row}>
            <label className={css.rowText} htmlFor={`${id}-${limit.field}`}>
              <span className={css.rowTitle}>{t(limit.titleKey)}</span>
              <span className={css.rowDescription}>{t(limit.hint)}</span>
            </label>
            <div className={css.rowControl}>
              <Input id={`${id}-${limit.field}`} className={css.number ?? ''} type="number" inputMode="numeric"
                min={limit.min} max={limit.max} step={1} value={String(settings[limit.field])}
                aria-label={t(limit.titleKey)}
                onChange={changeNumber(limit.field, limit.min, limit.max)} />
            </div>
          </div>
        ))}
      </div>
    </section>

    <p className={css.note}>{t('automationPrivacy')}</p>
    {status === 'idle' ? null : <p role={status === 'failed' ? 'alert' : 'status'} className={status === 'failed' ? css.failure : css.saved}>
      {t(status === 'failed' ? 'automationSaveFailed' : 'automationSaved')}
    </p>}
  </section>
}
