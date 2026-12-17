/** Mail provider selection, account identity and credential status. */
/* oxlint-disable react-perf/jsx-no-new-function-as-prop -- Settings handlers use current draft values. */
import { useEffect, useId, useState, type ReactNode } from 'react'
import { Button, Input } from '@deepseek-ai/dsh-client-ui-primitives/client'
import type { ConfigFormSnapshot } from '@deepseek-ai/dsh-client-ui-settings/client'
import type { HostObservable, InjectFace, PropsLocale } from '@deepseek-ai/dsh-client-ui-slots/client'
import type { AgentMailAuthMode, MailProviderChoice, MailSettings } from '../mail-settings.ts'
import { DEFAULT_MAIL_SETTINGS } from '../mail-settings.ts'
import type { MailLocaleKey } from './locales.ts'
import css from './MailSection.module.css'

/** Settings page dependencies. */
export interface MailInjected {
  readonly hooks: { readonly mail: HostObservable<ConfigFormSnapshot<MailSettings>> }
  readonly save: (field: keyof MailSettings, value: MailSettings[keyof MailSettings]) => Promise<boolean>
  readonly describeCredential: (reference: string) => Promise<boolean | undefined>
  readonly saveCredential: (reference: string, value: string) => Promise<boolean>
}

type Props = PropsLocale<'employment.mail'> & InjectFace<MailInjected>

/** Pure view props for the credential-aware section. */
export interface MailSectionViewProps {
  readonly settings: MailSettings
  readonly credentialConfigured?: boolean | undefined
  readonly save: MailInjected['save']
  readonly saveCredential: (reference: string, value: string) => Promise<boolean>
  readonly t: (key: MailLocaleKey) => string
}

/**
 * Bind the shared settings hook and credential status, then render the view.
 * @param props - locale seat, shared settings hook and credential callbacks.
 */
export function MailSection({ useMail, save, describeCredential, saveCredential, t }: Props) {
  const snapshot = useMail(value => value)
  const settings: MailSettings = { ...DEFAULT_MAIL_SETTINGS, ...snapshot.value }
  const [configured, setConfigured] = useState<boolean | undefined>(undefined)
  useEffect(() => {
    const state = { active: true }
    setConfigured(undefined)
    void (async () => {
      let next: boolean | undefined
      try {
        next = await describeCredential(settings.credentialRef)
      } catch (_describeError: unknown) {
        // A failed status read reports unknown rather than claiming configured.
        next = undefined
      }
      if (state.active) setConfigured(next)
    })()
    return () => { state.active = false }
  }, [describeCredential, settings.credentialRef])
  return <MailSectionView settings={settings} credentialConfigured={configured} save={save}
    saveCredential={saveCredential} t={t} />
}

function providerHint(provider: MailProviderChoice, t: (key: MailLocaleKey) => string): string {
  if (provider === 'none') return t('mailDisabledNotice')
  if (provider === 'gmail') return t('mailGmailNotice')
  return t('mailAccountHint')
}

function credentialStatusText(configured: boolean | undefined, t: (key: MailLocaleKey) => string): string {
  if (configured === true) return t('mailStatusConnected')
  if (configured === false) return t('mailStatusNotConnected')
  return ''
}

function StatusLine({ failed, text }: { readonly failed: boolean; readonly text: string }): ReactNode {
  return <p role={failed ? 'alert' : 'status'} className={failed ? css.failure : css.saved}>{text}</p>
}

/**
 * Render the provider, account and credential rows from resolved settings.
 * @param props - current settings, credential state, save callbacks and locale seat.
 */
export function MailSectionView({ settings, credentialConfigured, save, saveCredential, t }: MailSectionViewProps) {
  const id = useId()
  const [provider, setProvider] = useState<MailProviderChoice>(settings.provider)
  const [accountId, setAccountId] = useState(settings.accountId)
  const [authMode, setAuthMode] = useState<AgentMailAuthMode>(settings.authMode)
  const [credentialRef, setCredentialRef] = useState(settings.credentialRef)
  const [apiKey, setApiKey] = useState('')
  const [status, setStatus] = useState<'idle' | 'saved' | 'failed'>('idle')
  const [keyStatus, setKeyStatus] = useState<'idle' | 'saved' | 'failed'>('idle')
  const busy = status === 'saved' || status === 'failed'

  const commit = (field: keyof MailSettings, value: MailSettings[keyof MailSettings], onDone?: () => void): void => {
    setStatus('idle')
    void (async () => {
      let ok = false
      try {
        ok = await save(field, value)
      } catch (_saveError: unknown) {
        // Save errors are surfaced through the localized status row.
        ok = false
      }
      setStatus(ok ? 'saved' : 'failed')
      if (ok) onDone?.()
    })()
  }

  const saveKey = (): void => {
    setKeyStatus('idle')
    void (async () => {
      let ok = false
      try {
        ok = await saveCredential(credentialRef.trim(), apiKey)
      } catch (_credentialError: unknown) {
        // Credential write failures are surfaced without echoing the value.
        ok = false
      }
      setKeyStatus(ok ? 'saved' : 'failed')
      if (ok) setApiKey('')
    })()
  }

  const changeProvider = (next: MailProviderChoice): void => {
    setProvider(next)
    commit('provider', next)
  }

  let accountRow: ReactNode = null
  if (provider !== 'none') {
    accountRow = <div className={css.row}>
      <label className={css.rowText} htmlFor={`${id}-account`}>
        <span className={css.rowTitle}>{t('mailAccount')}</span>
        <span className={css.rowDescription}>{t('mailAccountHint')}</span>
      </label>
      <div className={css.rowControl}>
        <Input id={`${id}-account`} className={css.field} value={accountId}
          aria-label={t('mailAccount')}
          onChange={(event) => { setAccountId(event.target.value) }}
          onBlur={() => { commit('accountId', accountId.trim()) }} />
      </div>
    </div>
  }

  let keyMessage: ReactNode = null
  if (keyStatus !== 'idle') {
    keyMessage = <StatusLine failed={keyStatus === 'failed'}
      text={t(keyStatus === 'failed' ? 'mailSaveFailed' : 'mailSaved')} />
  }

  let agentRows: ReactNode = null
  if (provider === 'agentmail') {
    agentRows = <>
      <div className={css.row}>
        <label className={css.rowText} htmlFor={`${id}-auth`}>
          <span className={css.rowTitle}>{t('mailAuthMode')}</span>
        </label>
        <div className={css.rowControl}>
          <select id={`${id}-auth`} className={css.select} value={authMode}
            aria-label={t('mailAuthMode')}
            onChange={(event) => {
              const next = event.target.value as AgentMailAuthMode
              setAuthMode(next)
              commit('authMode', next)
            }}>
            <option value="auto">{t('mailAuthAuto')}</option>
            <option value="api-key">{t('mailAuthApiKey')}</option>
            <option value="oauth">{t('mailAuthOAuth')}</option>
          </select>
        </div>
      </div>
      <div className={css.row}>
        <label className={css.rowText} htmlFor={`${id}-ref`}>
          <span className={css.rowTitle}>{t('mailCredentialRef')}</span>
          <span className={css.rowDescription}>{t('mailCredentialRefHint')}</span>
        </label>
        <div className={css.rowControl}>
          <Input id={`${id}-ref`} className={css.field} value={credentialRef}
            aria-label={t('mailCredentialRef')}
            onChange={(event) => { setCredentialRef(event.target.value) }}
            onBlur={() => { commit('credentialRef', credentialRef.trim()) }} />
        </div>
      </div>
      <div className={css.row}>
        <div className={css.rowText}>
          <span className={css.rowTitle}>{t('mailApiKey')}</span>
          <span className={css.rowDescription}>{t('mailApiKeyHint')}</span>
          <span className={css.status} role="status">
            {credentialStatusText(credentialConfigured, t)}
          </span>
        </div>
        <div className={css.rowControl}>
          <div className={css.keyRow}>
            <Input type="password" autoComplete="new-password" value={apiKey} className={css.field}
              aria-label={t('mailApiKey')}
              onChange={(event) => { setApiKey(event.target.value) }} />
            <Button disabled={apiKey === '' || credentialRef.trim() === ''} onClick={saveKey}>{t('mailSaveKey')}</Button>
          </div>
        </div>
      </div>
      {keyMessage}
    </>
  }

  let saveMessage: ReactNode = null
  if (busy) {
    saveMessage = <StatusLine failed={status === 'failed'}
      text={t(status === 'failed' ? 'mailSaveFailed' : 'mailSaved')} />
  }

  return <section className={css.section} aria-labelledby={`${id}-title`}>
    <section className={css.group} aria-labelledby={`${id}-title`}>
      <h3 id={`${id}-title`} className={css.groupTitle}>{t('mailTitle')}</h3>
      <p className={css.note}>{t('mailDescription')}</p>
      <div className={css.card}>
        <div className={css.row}>
          <label className={css.rowText} htmlFor={`${id}-provider`}>
            <span className={css.rowTitle}>{t('mailProvider')}</span>
            <span className={css.rowDescription}>{providerHint(provider, t)}</span>
          </label>
          <div className={css.rowControl}>
            <select id={`${id}-provider`} className={css.select} value={provider}
              aria-label={t('mailProvider')}
              onChange={(event) => { changeProvider(event.target.value as MailProviderChoice) }}>
              <option value="none">{t('mailProviderNone')}</option>
              <option value="agentmail">{t('mailProviderAgentMail')}</option>
              <option value="gmail">{t('mailProviderGmail')}</option>
            </select>
          </div>
        </div>
        {accountRow}
        {agentRows}
      </div>
    </section>
    <p className={css.note}>{t('mailPrivacy')}</p>
    {saveMessage}
  </section>
}
