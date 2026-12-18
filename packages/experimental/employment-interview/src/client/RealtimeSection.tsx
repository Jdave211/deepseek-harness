/** Realtime interview provider, allowance, consent and retention preferences. */
/* oxlint-disable react-perf/jsx-no-new-function-as-prop -- Settings handlers read the current draft. */
import { useId, useState, type ReactNode } from 'react'
import { Checkbox, Input, Switch } from '@deepseek-ai/dsh-client-ui-primitives/client'
import type { ConfigFormSnapshot } from '@deepseek-ai/dsh-client-ui-settings/client'
import type { HostObservable, InjectFace, PropsLocale } from '@deepseek-ai/dsh-client-ui-slots/client'
import type { InterviewRealtimeProviderId, InterviewRealtimeSettings } from '../realtime-settings.ts'
import {
  DEFAULT_INTERVIEW_REALTIME_SETTINGS, GEMINI_LIVE_DEFAULT_MODEL, OPENAI_REALTIME_DEFAULT_MODEL,
} from '../realtime-settings.ts'
import type { RealtimeLocaleKey } from './realtime-locales.ts'
import css from './RealtimeSection.module.css'

type RealtimeClass = 'section' | 'group' | 'groupTitle' | 'card' | 'row' | 'rowText' | 'rowTitle'
  | 'rowDescription' | 'rowControl' | 'field' | 'select' | 'note' | 'saved' | 'failure'
const classes = css as Readonly<Record<RealtimeClass, string>>

/** Preferences page dependencies. */
export interface RealtimeInjected {
  readonly hooks: { readonly realtime: HostObservable<ConfigFormSnapshot<InterviewRealtimeSettings>> }
  readonly save: (
    field: keyof InterviewRealtimeSettings,
    value: InterviewRealtimeSettings[keyof InterviewRealtimeSettings],
  ) => Promise<boolean>
}

type Props = PropsLocale<'employment.interview.realtime'> & InjectFace<RealtimeInjected>

/** Pure view props. */
export interface RealtimeSectionViewProps {
  readonly settings: InterviewRealtimeSettings
  readonly save: RealtimeInjected['save']
  readonly t: (key: RealtimeLocaleKey) => string
}

function StatusLine({ failed, text }: { readonly failed: boolean; readonly text: string }): ReactNode {
  return <p role={failed ? 'alert' : 'status'} className={failed ? classes.failure : classes.saved}>{text}</p>
}

function retentionLabel(mode: InterviewRealtimeSettings['retentionMode'], t: (key: RealtimeLocaleKey) => string): string {
  if (mode === 'ephemeral') return t('realtimeRetentionEphemeral')
  if (mode === 'transcript-and-recording') return t('realtimeRetentionRecording')
  return t('realtimeRetentionTranscript')
}

function fallbackLabel(mode: InterviewRealtimeSettings['disconnectFallback'], t: (key: RealtimeLocaleKey) => string): string {
  if (mode === 'text') return t('realtimeFallbackText')
  return t('realtimeFallbackReview')
}

function effectiveSeconds(settings: InterviewRealtimeSettings): number {
  if (settings.maxSpendUSD > 0 && settings.usdPerMinute > 0) {
    return Math.min(settings.maxSessionSeconds, Math.floor(settings.maxSpendUSD / settings.usdPerMinute * 60))
  }
  return settings.maxSessionSeconds
}

/**
 * Bind the shared settings hook and render the realtime preference view.
 * @param props - locale seat, shared settings hook and save callback.
 */
export function RealtimeSection({ useRealtime, save, t }: Props) {
  const snapshot = useRealtime(value => value)
  const settings: InterviewRealtimeSettings = { ...DEFAULT_INTERVIEW_REALTIME_SETTINGS, ...snapshot.value }
  return <RealtimeSectionView settings={settings} save={save} t={t} />
}

/**
 * Render realtime provider and allowance settings from resolved values.
 * @param props - current settings, save callback and locale seat.
 */
export function RealtimeSectionView({ settings, save, t }: RealtimeSectionViewProps) {
  const id = useId()
  const [status, setStatus] = useState<'idle' | 'saved' | 'failed'>('idle')
  const [provider, setProvider] = useState<InterviewRealtimeProviderId>(settings.providerId)
  const [model, setModel] = useState(settings.model)
  const [credentialRef, setCredentialRef] = useState(settings.credentialRef)
  const [maxSessionSeconds, setMaxSessionSeconds] = useState(String(settings.maxSessionSeconds))
  const [maxSpendUSD, setMaxSpendUSD] = useState(String(settings.maxSpendUSD))
  const [usdPerMinute, setUsdPerMinute] = useState(String(settings.usdPerMinute))
  const [priceSource, setPriceSource] = useState(settings.priceSource)
  const [priceVersion, setPriceVersion] = useState(settings.priceVersion)
  const [retentionMode, setRetentionMode] = useState(settings.retentionMode)
  const [camera, setCamera] = useState(settings.camera)
  const [disconnectFallback, setDisconnectFallback] = useState(settings.disconnectFallback)
  const [consent, setConsent] = useState(settings.consentAcknowledged)
  const [enabled, setEnabled] = useState(settings.enabled)

  type Entry = readonly [keyof InterviewRealtimeSettings, InterviewRealtimeSettings[keyof InterviewRealtimeSettings]]
  const commit = (entries: readonly Entry[]): void => {
    setStatus('idle')
    void (async () => {
      let ok = true
      for (const [field, value] of entries) ok = await save(field, value) && ok
      setStatus(ok ? 'saved' : 'failed')
    })()
  }

  const saveNumber = (field: 'maxSessionSeconds' | 'maxSpendUSD' | 'usdPerMinute', raw: string, parse: (value: string) => number | undefined): void => {
    const value = parse(raw)
    if (value === undefined) return
    commit([[field, value]])
  }

  const integerInRange = (min: number, max: number) => (value: string): number | undefined => {
    const parsed = Number(value)
    return Number.isInteger(parsed) && parsed >= min && parsed <= max ? parsed : undefined
  }
  const decimalInRange = (min: number, max: number) => (value: string): number | undefined => {
    const parsed = Number(value)
    return Number.isFinite(parsed) && parsed >= min && parsed <= max ? parsed : undefined
  }

  const changeProvider = (next: InterviewRealtimeProviderId): void => {
    const previousDefault = provider === 'gemini-live' ? GEMINI_LIVE_DEFAULT_MODEL : OPENAI_REALTIME_DEFAULT_MODEL
    const nextDefault = next === 'gemini-live' ? GEMINI_LIVE_DEFAULT_MODEL : OPENAI_REALTIME_DEFAULT_MODEL
    setProvider(next)
    if (model === previousDefault) {
      setModel(nextDefault)
      commit([['providerId', next], ['model', nextDefault]])
      return
    }
    commit([['providerId', next]])
  }

  const changeRetention = (next: InterviewRealtimeSettings['retentionMode']): void => {
    setRetentionMode(next)
    const recording = next === 'transcript-and-recording'
    commit([['retentionMode', next], ['recording', recording]])
  }

  const changeConsent = (next: boolean): void => {
    setConsent(next)
    if (!next) {
      setEnabled(false)
      commit([['consentAcknowledged', next], ['enabled', false]])
      return
    }
    commit([['consentAcknowledged', next]])
  }

  const changeEnabled = (next: boolean): void => {
    setEnabled(next)
    commit([['enabled', next]])
  }

  const effective = effectiveSeconds({
    ...settings, maxSessionSeconds: Number(maxSessionSeconds), maxSpendUSD: Number(maxSpendUSD), usdPerMinute: Number(usdPerMinute),
  })
  const capText = t('realtimeEffectiveCap').replace('{seconds}', String(effective))
  let statusMessage: ReactNode = null
  if (status !== 'idle') {
    statusMessage = <StatusLine failed={status === 'failed'}
      text={t(status === 'failed' ? 'realtimeSaveFailed' : 'realtimeSaved')} />
  }

  return <section className={classes.section} aria-labelledby={`${id}-title`}>
    <section className={classes.group} aria-labelledby={`${id}-title`}>
      <h3 id={`${id}-title`} className={classes.groupTitle}>{t('realtimeTitle')}</h3>
      <p className={classes.note}>{t('realtimeDescription')}</p>
      <div className={classes.card}>
        <div className={classes.row}>
          <div className={classes.rowText}>
            <div className={classes.rowTitle}>{t('realtimeConsent')}</div>
          </div>
          <div className={classes.rowControl}>
            <Checkbox checked={consent} label={t('realtimeConsent')} onChange={changeConsent} />
          </div>
        </div>
        <div className={classes.row}>
          <div className={classes.rowText}>
            <div className={classes.rowTitle}>{t('realtimeEnabled')}</div>
          </div>
          <div className={classes.rowControl}>
            <Switch checked={enabled} disabled={!consent && !enabled} label={t('realtimeEnabled')} onChange={changeEnabled} />
          </div>
        </div>
        <div className={classes.row}>
          <label className={classes.rowText} htmlFor={`${id}-provider`}>
            <span className={classes.rowTitle}>{t('realtimeProvider')}</span>
          </label>
          <div className={classes.rowControl}>
            <select id={`${id}-provider`} className={classes.select} value={provider} aria-label={t('realtimeProvider')}
              onChange={(event) => { changeProvider(event.target.value as InterviewRealtimeProviderId) }}>
              <option value="gemini-live">{t('realtimeProviderGemini')}</option>
              <option value="openai-realtime">{t('realtimeProviderOpenAI')}</option>
            </select>
          </div>
        </div>
        <div className={classes.row}>
          <label className={classes.rowText} htmlFor={`${id}-model`}>
            <span className={classes.rowTitle}>{t('realtimeModel')}</span>
            <span className={classes.rowDescription}>{t('realtimeModelHint')}</span>
          </label>
          <div className={classes.rowControl}>
            <Input id={`${id}-model`} className={classes.field} value={model} aria-label={t('realtimeModel')}
              onChange={(event) => { setModel(event.target.value) }}
              onBlur={() => { commit([['model', model.trim()]]) }} />
          </div>
        </div>
        <div className={classes.row}>
          <label className={classes.rowText} htmlFor={`${id}-credential`}>
            <span className={classes.rowTitle}>{t('realtimeCredentialRef')}</span>
            <span className={classes.rowDescription}>{t('realtimeCredentialRefHint')}</span>
          </label>
          <div className={classes.rowControl}>
            <Input id={`${id}-credential`} className={classes.field} value={credentialRef} aria-label={t('realtimeCredentialRef')}
              onChange={(event) => { setCredentialRef(event.target.value) }}
              onBlur={() => { commit([['credentialRef', credentialRef.trim()]]) }} />
          </div>
        </div>
      </div>
    </section>

    <section className={classes.group} aria-labelledby={`${id}-caps`}>
      <h3 id={`${id}-caps`} className={classes.groupTitle}>{t('realtimeCaps')}</h3>
      <div className={classes.card}>
        <div className={classes.row}>
          <label className={classes.rowText} htmlFor={`${id}-seconds`}>
            <span className={classes.rowTitle}>{t('realtimeMaxSession')}</span>
          </label>
          <div className={classes.rowControl}>
            <Input id={`${id}-seconds`} className={classes.field} type="number" inputMode="numeric" min={1} max={86_400}
              value={maxSessionSeconds} aria-label={t('realtimeMaxSession')}
              onChange={(event) => { setMaxSessionSeconds(event.target.value) }}
              onBlur={() => { saveNumber('maxSessionSeconds', maxSessionSeconds, integerInRange(1, 86_400)) }} />
          </div>
        </div>
        <div className={classes.row}>
          <label className={classes.rowText} htmlFor={`${id}-spend`}>
            <span className={classes.rowTitle}>{t('realtimeMaxSpend')}</span>
            <span className={classes.rowDescription}>{t('realtimeMaxSpendHint')}</span>
          </label>
          <div className={classes.rowControl}>
            <Input id={`${id}-spend`} className={classes.field} type="number" inputMode="decimal" min={0} max={10_000}
              value={maxSpendUSD} aria-label={t('realtimeMaxSpend')}
              onChange={(event) => { setMaxSpendUSD(event.target.value) }}
              onBlur={() => { saveNumber('maxSpendUSD', maxSpendUSD, decimalInRange(0, 10_000)) }} />
          </div>
        </div>
        <div className={classes.row}>
          <label className={classes.rowText} htmlFor={`${id}-rate`}>
            <span className={classes.rowTitle}>{t('realtimePricePerMinute')}</span>
          </label>
          <div className={classes.rowControl}>
            <Input id={`${id}-rate`} className={classes.field} type="number" inputMode="decimal" min={0} max={1_000}
              value={usdPerMinute} aria-label={t('realtimePricePerMinute')}
              onChange={(event) => { setUsdPerMinute(event.target.value) }}
              onBlur={() => { saveNumber('usdPerMinute', usdPerMinute, decimalInRange(0, 1_000)) }} />
          </div>
        </div>
        <div className={classes.row}>
          <label className={classes.rowText} htmlFor={`${id}-source`}>
            <span className={classes.rowTitle}>{t('realtimePriceSource')}</span>
          </label>
          <div className={classes.rowControl}>
            <Input id={`${id}-source`} className={classes.field} value={priceSource} aria-label={t('realtimePriceSource')}
              onChange={(event) => { setPriceSource(event.target.value) }}
              onBlur={() => { commit([['priceSource', priceSource.trim()]]) }} />
          </div>
        </div>
        <div className={classes.row}>
          <label className={classes.rowText} htmlFor={`${id}-version`}>
            <span className={classes.rowTitle}>{t('realtimePriceVersion')}</span>
          </label>
          <div className={classes.rowControl}>
            <Input id={`${id}-version`} className={classes.field} value={priceVersion} aria-label={t('realtimePriceVersion')}
              onChange={(event) => { setPriceVersion(event.target.value) }}
              onBlur={() => { commit([['priceVersion', priceVersion.trim()]]) }} />
          </div>
        </div>
      </div>
      <p className={classes.note}>{capText}</p>
    </section>

    <section className={classes.group} aria-labelledby={`${id}-capture`}>
      <h3 id={`${id}-capture`} className={classes.groupTitle}>{t('realtimeRetention')}</h3>
      <div className={classes.card}>
        <div className={classes.row}>
          <label className={classes.rowText} htmlFor={`${id}-retention`}>
            <span className={classes.rowTitle}>{t('realtimeRetention')}</span>
          </label>
          <div className={classes.rowControl}>
            <select id={`${id}-retention`} className={classes.select} value={retentionMode}
              aria-label={t('realtimeRetention')}
              onChange={(event) => { changeRetention(event.target.value as InterviewRealtimeSettings['retentionMode']) }}>
              <option value="ephemeral">{t('realtimeRetentionEphemeral')}</option>
              <option value="transcript">{t('realtimeRetentionTranscript')}</option>
              <option value="transcript-and-recording">{t('realtimeRetentionRecording')}</option>
            </select>
          </div>
        </div>
        <div className={classes.row}>
          <div className={classes.rowText}>
            <div className={classes.rowTitle}>{t('realtimeCamera')}</div>
          </div>
          <div className={classes.rowControl}>
            <Switch checked={camera} label={t('realtimeCamera')} onChange={(next) => { setCamera(next); commit([['camera', next]]) }} />
          </div>
        </div>
        <div className={classes.row}>
          <div className={classes.rowText}>
            <div className={classes.rowTitle}>{t('realtimeRecording')}</div>
            <div className={classes.rowDescription}>{t('realtimeRecordingHint')}</div>
          </div>
          <div className={classes.rowControl}>
            <Switch checked={retentionMode === 'transcript-and-recording'}
              label={t('realtimeRecording')}
              onChange={(next) => { changeRetention(next ? 'transcript-and-recording' : 'transcript') }} />
          </div>
        </div>
        <div className={classes.row}>
          <label className={classes.rowText} htmlFor={`${id}-fallback`}>
            <span className={classes.rowTitle}>{t('realtimeFallback')}</span>
          </label>
          <div className={classes.rowControl}>
            <select id={`${id}-fallback`} className={classes.select} value={disconnectFallback}
              aria-label={t('realtimeFallback')}
              onChange={(event) => {
                const next = event.target.value as InterviewRealtimeSettings['disconnectFallback']
                setDisconnectFallback(next)
                commit([['disconnectFallback', next]])
              }}>
              <option value="text">{t('realtimeFallbackText')}</option>
              <option value="record-and-review">{t('realtimeFallbackReview')}</option>
            </select>
          </div>
        </div>
      </div>
      <p className={classes.note}>{t('realtimeCleanup')}</p>
      <p className={classes.note}>{retentionLabel(retentionMode, t)} · {fallbackLabel(disconnectFallback, t)}</p>
    </section>
    <p className={classes.note}>{t('realtimePrivacy')}</p>
    {statusMessage}
  </section>
}
