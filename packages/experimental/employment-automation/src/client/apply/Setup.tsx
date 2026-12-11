/** Existing Plugins-page section for hidden credentials, standing grants and imported source PDFs. */
/* oxlint-disable react-perf/jsx-no-new-function-as-prop -- Small setup forms use current values in input handlers. */
import { useEffect, useState } from 'react'
import { z } from 'zod'
import { Button, Checkbox, Input, StateDot } from '@deepseek-ai/dsh-client-ui-primitives/client'
import type { HostObservable, InjectFace, PropsLocale, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots/client'
import type {} from '@deepseek-ai/dsh-client-ui-plugin-manager/client'
import type { ApplyAction } from '@deepseek-ai/dsh-employment-apply/types'
import type { ApplySetupController, ApplySetupState } from './controller.ts'
import css from './Setup.module.css'

/** Dependencies injected by the plugin registration. */
export interface SetupInjected {
  readonly controller: ApplySetupController
  readonly hooks: { readonly setup: HostObservable<ApplySetupState> }
}

type Props = PropsRuntime<'plugins.detail.section'> & PropsLocale<'employment.apply'> & InjectFace<SetupInjected>

/** Render only on this capability's bundle or row page. */
export function ApplySetup(props: Props) {
  const { subject } = props
  if (subject.kind === 'item') return null
  if (['@deepseek-ai/dsh-gmail', '@deepseek-ai/dsh-google-calendar'].includes(subject.pkg.name)) return <GoogleSetup {...props} />
  if (subject.pkg.name === '@deepseek-ai/dsh-agentmail') return <AgentMailSetup {...props} />
  if (subject.pkg.name !== '@deepseek-ai/dsh-employment-apply') return null
  return <SetupBody {...props} />
}

function GoogleSetup({ controller, useSetup, t }: Props) {
  const state = useSetup(value => value)
  const [clientId, setClientId] = useState('')
  const [secret, setSecret] = useState('')
  const save = async (id = clientId, value = secret): Promise<void> => {
    if (await controller.google(id, value)) setSecret('')
  }
  return <details className={css.setup}><summary>{t('googleSetup')}</summary><p>{t('googleHelp')}</p>
    <a href="https://developers.google.com/workspace/guides/configure-mcp-servers" target="_blank" rel="noreferrer">{t('setupGuide')}</a>
    <label className={css.field}>{t('clientId')}<Input value={clientId} onChange={(event) => { setClientId(event.target.value) }} /></label>
    <label className={css.field}>{t('clientSecret')}<Input type="password" autoComplete="new-password" value={secret}
      onChange={(event) => { setSecret(event.target.value) }} /></label>
    <Button disabled={state.busy || clientId === ''} onClick={() => { void save() }}>{t('saveConnection')}</Button>
    <label className={css.import}>{t('importGoogle')}<input type="file" accept="application/json" disabled={state.busy} onChange={(event) => {
      const file = event.target.files?.[0]
      if (file !== undefined && file.size > 262144) controller.fail()
      else if (file !== undefined) void file.text().then(async (text) => {
        try {
          const parsed = z.object({ installed: z.object({
            client_id: z.string(), client_secret: z.string().optional(),
          }) }).parse(JSON.parse(text))
          setClientId(parsed.installed.client_id)
          await save(parsed.installed.client_id, parsed.installed.client_secret ?? '')
        } catch (_error) { controller.fail() }
      })
      event.target.value = ''
    }} /></label>
    {state.result === undefined ? null : <p role={state.result === 'failed' ? 'alert' : 'status'}>{t(state.result)}</p>}
  </details>
}

function AgentMailSetup({ controller, useSetup, t }: Props) {
  const state = useSetup(value => value)
  const [key, setKey] = useState('')
  return <details className={css.setup}><summary>{t('agentmailKey')}</summary><p>{t('agentmailHelp')}</p>
    <label className={css.field}>{t('apiKey')}<Input type="password" autoComplete="new-password" value={key}
      onChange={(event) => { setKey(event.target.value) }} /></label>
    <Button disabled={state.busy || key === ''} onClick={() => { void controller.agentmail(key).then((saved) => { if (saved) setKey('') }) }}>{t('saveConnection')}</Button>
    <Button disabled={state.busy} onClick={() => { void controller.agentmail('') }}>{t('useOAuth')}</Button>
    {state.result === undefined ? null : <p role={state.result === 'failed' ? 'alert' : 'status'}>{t(state.result)}</p>}
  </details>
}

function SetupBody({ controller, useSetup, t }: Props) {
  const state = useSetup(value => value)
  const [label, setLabel] = useState('')
  const [origin, setOrigin] = useState('')
  const [value, setValue] = useState('')
  const [solver, setSolver] = useState(false)
  const [grantOrigin, setGrantOrigin] = useState('')
  const [actions, setActions] = useState<ApplyAction[]>(['create_account', 'apply'])
  const [hours, setHours] = useState(24)
  const [maxActions, setMaxActions] = useState(20)
  const [maxCaptcha, setMaxCaptcha] = useState(3)
  useEffect(() => { void controller.request({ op: 'state' }) }, [controller])
  if (controller.bridge === undefined) return <p>{t('desktop')}</p>
  const toggle = (action: ApplyAction, checked: boolean): void => {
    setActions(current => checked ? [...current, action] : current.filter(item => item !== action))
  }
  const save = async (): Promise<void> => {
    if (await controller.request({ op: 'put-secret', label, origin: solver ? 'https://api.2captcha.com' : origin,
      kind: solver ? 'captcha-key' : 'password', value })) setValue('')
  }
  return <section className={css.setup}>
    <h3>{t('passwords')}</h3><p>{t('passwordHelp')}</p>
    <div className={css.fields}>
      <label className={css.field}>{t('label')}<Input value={label} onChange={(event) => { setLabel(event.target.value) }} /></label>
      <label className={css.field}>{t('origin')}<Input value={solver ? 'https://api.2captcha.com' : origin} disabled={solver}
        onChange={(event) => { setOrigin(event.target.value) }} /></label>
      <label className={css.field}>{t('password')}<Input type="password" autoComplete="new-password" value={value}
        onChange={(event) => { setValue(event.target.value) }} /></label>
      <Checkbox checked={solver} onChange={setSolver} label={t('captchaKey')} />
      <Button disabled={state.busy || label === '' || value === '' || (!solver && origin === '')}
        onClick={() => { void save() }}>{t('save')}</Button>
    </div>
    {state.data?.secrets.length === 0 ? <p>{t('noSecrets')}</p> : state.data?.secrets.map(secret =>
      <div key={secret.id} className={css.row}><span>{secret.label}<small>{secret.origin}</small><code>{secret.id}</code></span>
        <Button disabled={state.busy} onClick={() => { void controller.request({ op: 'delete-secret', id: secret.id }) }}>{t('remove')}</Button></div>)}
    <h3>{t('grants')}</h3><p>{t('grantHelp')}</p>
    <div className={css.fields}>
      <label className={css.field}>{t('origin')}<Input value={grantOrigin} onChange={(event) => { setGrantOrigin(event.target.value) }} /></label>
      <Checkbox checked={actions.includes('create_account')} onChange={(checked) => { toggle('create_account', checked) }} label={t('signup')} />
      <Checkbox checked={actions.includes('apply')} onChange={(checked) => { toggle('apply', checked) }} label={t('apply')} />
      <Checkbox checked={actions.includes('captcha')} onChange={(checked) => { toggle('captcha', checked) }} label={t('captcha')} />
      <div className={css.limits}>
        <label className={css.field}>{t('hours')}<Input type="number" value={hours} min={1} max={720} onChange={(event) => { setHours(Number(event.target.value)) }} /></label>
        <label className={css.field}>{t('maxActions')}<Input type="number" value={maxActions} min={1} max={1000} onChange={(event) => { setMaxActions(Number(event.target.value)) }} /></label>
        <label className={css.field}>{t('maxCaptcha')}<Input type="number" value={maxCaptcha} min={0} max={100} onChange={(event) => { setMaxCaptcha(Number(event.target.value)) }} /></label>
      </div>
      <Button disabled={state.busy || grantOrigin === '' || actions.length === 0} onClick={() => {
        void controller.request({ op: 'grant', origin: grantOrigin, actions, hours, maxActions, maxCaptchaAttempts: maxCaptcha })
      }}>{t('grant')}</Button>
    </div>
    {state.data?.grants.length === 0 ? <p>{t('noGrants')}</p> : state.data?.grants.map(grant =>
      <div key={grant.id} className={css.row}><span>{grant.origin}<small>{grant.actions.map(action => t(action === 'create_account' ? 'signup' : action)).join(', ')} · {t('used')} {grant.usedActions}/{grant.maxActions}</small>
        <small>{t('expires')} {new Date(grant.expiresAt).toLocaleString()}</small></span>
      <Button disabled={state.busy} onClick={() => { void controller.request({ op: 'revoke', id: grant.id }) }}>{t('revoke')}</Button></div>)}
    <h3>{t('resumes')}</h3><p>{t('resumeHelp')}</p>
    <label className={css.import}>{t('importResume')}<input type="file" accept="application/pdf" disabled={state.busy} onChange={(event) => {
      const file = event.target.files?.[0]
      if (file !== undefined && file.size > 8_388_608) controller.fail()
      else if (file !== undefined) void file.arrayBuffer().then(bytes => controller.request({ op: 'import-resume', name: file.name, bytes: [...new Uint8Array(bytes)] }))
      event.target.value = ''
    }} /></label>
    {state.data?.resumes.length === 0 ? <p>{t('noResumes')}</p> : state.data?.resumes.map(resume =>
      <div key={resume.id} className={css.row}><span>{resume.name}<code>{resume.id}</code></span></div>)}
    {state.busy ? <StateDot state="ongoing" /> : null}
    {state.result === undefined ? null : <p role={state.result === 'failed' ? 'alert' : 'status'}>{t(state.result)}</p>}
    <p>{t('privacy')}</p>
  </section>
}
