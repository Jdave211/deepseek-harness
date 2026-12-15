/** Known integrations expose account setup; arbitrary server configuration stays in Advanced. */
import { useCallback, useEffect, useState, type ReactNode, type ChangeEvent } from 'react'
import { Button, Input } from '@deepseek-ai/dsh-client-ui-primitives/client'
import type { InjectFace, PropsLocale, PropsRenderFactories, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots/client'
import type {} from '@deepseek-ai/dsh-client-ui-connector-account/client'
import type { CustomServersFace } from './custom-servers-store.ts'
import type { ConnectorsFace } from './connectors-store.ts'
import type { IntegrationSignInFace } from './integration-sign-in-store.ts'
import { CONNECTORS, type Connector } from './connectors.ts'
import { integrationPresets, presetDraft, type IntegrationPreset } from './integration-presets.ts'
import { INTEGRATION_ARTWORK } from './integration-artwork.ts'
import { ConnectorLogo } from './ConnectorLogo.tsx'
import { LinkedInConnection } from './LinkedInConnection.tsx'
import { draftFromEntry, type ServerDraft } from '../server-form.ts'
import css from './LinkedInConnection.module.css'

/** Guided pages reuse the existing installation, server and account owners. */
export type IntegrationConnectionProps = PropsRuntime<'connectors.integration'> & PropsRenderFactories & PropsLocale<'connectors'>
  & InjectFace<CustomServersFace & IntegrationSignInFace & {
    readonly hooks: ConnectorsFace['hooks']
    readonly version: string | undefined
    readonly ensureBundles: () => void
    readonly retryBundles: () => void
    readonly enableBundle: ConnectorsFace['setEnabled']
  }>

/**
 * Select the integration's guided setup without exposing a server editor.
 * @param props - service identity, installation, account state and navigation.
 * @returns the integration's existing account controls or a minimal credential/sign-in form.
 */
export function IntegrationConnection(props: IntegrationConnectionProps): ReactNode {
  if (props.integration === 'linkedin') return <LinkedInConnection {...props} />
  const bundle = CONNECTORS.find(item => item.id === props.integration)
  if (bundle !== undefined) return <BundleConnection {...props} bundle={bundle} />
  const preset = integrationPresets.find(item => item === props.integration)
  if (preset === undefined) throw new Error('The integration has no setup definition')
  return <PresetConnection key={preset} {...props} preset={preset} />
}

function BundleConnection(props: IntegrationConnectionProps & { readonly bundle: Connector }): ReactNode {
  const { t, bundle, ensureBundles, enableBundle } = props
  const state = props.useConnectors(snapshot => snapshot)
  const status = state.connectors[bundle.packageName]
  const enabled = status === 'enabled'
  const title = t(`${bundle.id}.title`)
  useEffect(() => { ensureBundles() }, [ensureBundles])
  const enable = useCallback((): void => {
    if (status === 'missing' && props.version !== undefined) props.install({ spec: `${bundle.packageName}@${props.version}`, title, version: props.version })
    else if (status === 'installed') enableBundle(bundle.packageName, true)
  }, [status, props.install, props.version, bundle.packageName, title, enableBundle])
  const advanced = useCallback((): void => { props.openPackage(bundle.packageName) }, [props.openPackage, bundle.packageName])
  const account = bundle.id === 'tencent-meeting' ? bundle.packageName : `mcp:${bundle.id}`
  return <article className={css.page} data-integration-connection={bundle.id}>
    <header className={css.header}><ConnectorLogo id={bundle.id} src={INTEGRATION_ARTWORK[bundle.id]} /><div>
      <h1>{title}</h1><p>{t(`${bundle.id}.description`)}</p>
    </div></header>
    {state.status === 'idle' || state.status === 'loading' ? <p role="status">{t('catalogue.loading')}</p> : null}
    {state.status === 'error' || state.failed === bundle.packageName ? <p className={css.notice} role="alert">
      {t('loadFailed')}<Button variant="ghost" size="sm" onClick={props.retryBundles}>{t('retry')}</Button>
    </p> : null}
    <section><p>{t('setup.oauth')}</p>
      {!enabled ? <Button variant="primary" onClick={enable}
        disabled={state.busy.includes(bundle.packageName) || (status !== 'missing' && status !== 'installed') || (status === 'missing' && props.version === undefined)}>
        {t('setup.enable', { name: title })}
      </Button> : props.renderFactorySlot('connector.account', { account, presentation: 'section' })}
    </section>
    {status === 'installed' || enabled ? <Button variant="ghost" size="sm" onClick={advanced}>{t('setup.advanced')}</Button> : null}
  </article>
}

function PresetConnection(props: IntegrationConnectionProps & { readonly preset: IntegrationPreset }): ReactNode {
  const { preset, t, ensure, save, setEnabled, setView, probe, signIn, resetSignIn } = props
  const state = props.useCustomServers(snapshot => snapshot)
  const server = state.servers.find(item => item.name === preset)
  const running = server?.state === 'on'
  const title = t(`${preset}.title`)
  const local = preset === 'google-workspace' || preset === 'microsoft-365'
  const tokenAuth = preset === 'perplexity' || preset === 'github'
  const account = props.useIntegrationSignIn(snapshot => local ? snapshot[preset] : undefined)
  const [email, setEmail] = useState('')
  const fingerprint = JSON.stringify(server?.raw)
  useEffect(() => { ensure() }, [ensure])
  useEffect(() => {
    if (!local) return
    resetSignIn(preset)
    return () => { resetSignIn(preset) }
  }, [local, preset, fingerprint, resetSignIn])
  const advanced = useCallback((): void => {
    if (server !== undefined) setView({ kind: 'server', id: server.id })
  }, [server, setView])
  const test = useCallback((): void => { probe(preset) }, [probe, preset])
  const enable = useCallback((): void => {
    if (server === undefined) void save(presetDraft(preset))
    else setEnabled(server.id, true)
  }, [server, save, preset, setEnabled])
  const editEmail = useCallback((event: ChangeEvent<HTMLInputElement>): void => { setEmail(event.target.value) }, [])
  const begin = useCallback((): void => { if (local) signIn(preset, 'begin', email.trim()) }, [local, preset, email, signIn])
  const check = useCallback((): void => { if (local) signIn(preset, 'check', email.trim()) }, [local, preset, email, signIn])
  const onSave = useCallback((draft: ServerDraft): Promise<boolean> => save(draft, server?.id), [save, server?.id])
  const template = presetDraft(preset)
  const initial = server === undefined ? template : undefined
  const draft = server?.raw === undefined ? initial : draftFromEntry(server.name, server.raw)
  let compatible = draft !== undefined && draft.transport === template.transport
  if (draft?.transport === 'stdio') compatible = compatible && draft.command === template.command && JSON.stringify(draft.args) === JSON.stringify(template.args)
  else if (draft !== undefined) compatible = compatible && draft.auth === template.auth
  const result = state.probes[preset]
  let probeText: string | undefined
  if (result?.status === 'passed') probeText = t('custom.probePassed', { count: String(result.tools) })
  else if (result?.status === 'failed') probeText = t('custom.probeFailed', { message: result.message })
  else if (result?.status === 'running') probeText = t('custom.probing')
  let help = t('setup.oauth')
  if (tokenAuth) help = t('setup.tokenHelp')
  else if (preset === 'google-workspace') help = t('setup.googleHelp')
  else if (preset === 'microsoft-365') help = t('setup.microsoftHelp')
  return <article className={css.page} data-integration-connection={preset}>
    <header className={css.header}><ConnectorLogo id={preset} src={INTEGRATION_ARTWORK[preset]} /><div>
      <h1>{title}</h1><p>{t(`${preset}.description`)}</p>
    </div></header>
    {state.status === 'idle' || state.status === 'loading' ? <p role="status">{t('catalogue.loading')}</p> : null}
    {state.status === 'error' || state.status === 'unavailable' ? <p className={css.notice} role="alert">{t('custom.loadFailed')}
      {state.status === 'error' ? <Button variant="ghost" size="sm" onClick={props.retry}>{t('retry')}</Button> : null}
    </p> : null}
    {state.failure !== undefined ? <p className={css.notice} role="alert">
      {state.failure.kind === 'conflict' ? t('custom.conflict') : t('custom.refused', { message: state.failure.message })}
      <Button variant="ghost" size="sm" onClick={props.dismissFailure}>{t('close')}</Button>
    </p> : null}
    <section><p>{help}</p>
      {!compatible ? <p role="alert">{t('setup.needsAdvanced')}</p> : null}
      {(tokenAuth || preset === 'google-workspace') && draft !== undefined && compatible
        ? <CredentialSetup key={server?.id ?? preset} initial={draft} google={preset === 'google-workspace'} saving={state.saving}
          ready={state.status === 'ready'} t={t} save={onSave} /> : null}
      {!tokenAuth && preset !== 'google-workspace' && server === undefined
        ? <Button variant="primary" onClick={enable} disabled={state.status !== 'ready' || state.saving}>{t('setup.enable', { name: title })}</Button> : null}
      {server?.state === 'off' && compatible ? <Button variant="primary" onClick={enable} disabled={state.status !== 'ready' || state.saving}>{t('setup.resume')}</Button> : null}
      {server?.state === 'failed' ? <p role="alert">{t('custom.failed', { message: server.error })}</p> : null}
      {running && compatible && !local && !tokenAuth && server.raw?.oauth !== undefined
        ? props.renderFactorySlot('connector.account', { account: `mcp:${preset}`, presentation: 'section' }) : null}
      {running && compatible && local ? <div className={css.form}>
        {preset === 'google-workspace' ? <label className={css.field}><span>{t('setup.email')}</span>
          <Input type="email" autoComplete="email" value={email} onChange={editEmail} />
        </label> : null}
        <div className={css.actions}>
          <Button variant="primary" onClick={begin} disabled={account?.busy || (preset === 'google-workspace' && email.trim() === '')}>{t('setup.signIn', { name: title })}</Button>
          <Button variant="outline" onClick={check} disabled={account?.busy || (preset === 'google-workspace' && email.trim() === '')}>{t('setup.checkAccount')}</Button>
        </div>
        {account?.busy ? <p role="status">{t('setup.signingIn')}</p> : null}
        {account?.failed ? <p role="alert">{t('setup.signInFailed')}</p> : null}
        {account?.result?.phase === 'connected' ? <p role="status">{t('setup.connected')}</p> : null}
        {account?.result?.phase === 'not-connected' ? <p role="status">{t('setup.notConnected')}</p> : null}
        {account?.result?.phase === 'waiting' ? <div className={css.challenge}>
          <p>{t('setup.finishSignIn')}</p>
          {account.result.code !== undefined ? <p><span>{t('setup.deviceCode')}</span> <code>{account.result.code}</code></p> : null}
          <a href={account.result.url} target="_blank" rel="noopener noreferrer">{t('setup.openSignIn')}</a>
        </div> : null}
      </div> : null}
      {server !== undefined ? <div className={css.actions}>
        <Button variant="ghost" size="sm" onClick={advanced}>{t('setup.advanced')}</Button>
        {running ? <Button variant="outline" size="sm" onClick={test} disabled={result?.status === 'running'}>{t('custom.probe')}</Button> : null}
      </div> : null}
      {result !== undefined ? <p role={result.status === 'failed' ? 'alert' : 'status'}>{probeText}</p> : null}
    </section>
  </article>
}

function CredentialSetup({ initial, google, saving, ready, t, save }: {
  readonly initial: ServerDraft
  readonly google: boolean
  readonly saving: boolean
  readonly ready: boolean
  readonly t: IntegrationConnectionProps['t']
  readonly save: (draft: ServerDraft) => Promise<boolean>
}): ReactNode {
  const [token, setToken] = useState('')
  const [clientId, setClientId] = useState(initial.env.find(row => row.key === 'GOOGLE_OAUTH_CLIENT_ID')?.value ?? '')
  const [secret, setSecret] = useState('')
  const editToken = useCallback((event: ChangeEvent<HTMLInputElement>): void => { setToken(event.target.value) }, [])
  const editClientId = useCallback((event: ChangeEvent<HTMLInputElement>): void => { setClientId(event.target.value) }, [])
  const editSecret = useCallback((event: ChangeEvent<HTMLInputElement>): void => { setSecret(event.target.value) }, [])
  const stored = initial.env.some(row => row.key === 'GOOGLE_OAUTH_CLIENT_SECRET' && row.ref !== undefined)
  const submit = useCallback((): void => {
    let draft = { ...initial, token }
    if (google) draft = { ...initial, env: initial.env.map((row) => {
      if (row.key === 'GOOGLE_OAUTH_CLIENT_ID') return { ...row, value: clientId.trim() }
      if (row.key === 'GOOGLE_OAUTH_CLIENT_SECRET') return { ...row, value: secret }
      return row
    }) }
    void save(draft).then((saved) => { if (saved) { setToken(''); setSecret('') } })
  }, [google, initial, clientId, secret, token, save])
  if (google) return <div className={css.form}>
    <details><summary>{t('setup.googleAppSetup')}</summary>
      <a href="https://workspacemcp.com/quick-start" target="_blank" rel="noopener noreferrer">{t('setup.googleGuide')}</a>
      <div className={css.form}>
        <label className={css.field}><span>{t('setup.googleClientId')}</span><Input value={clientId} onChange={editClientId} /></label>
        <label className={css.field}><span>{t('setup.googleClientSecret')}</span><Input type="password" autoComplete="off" value={secret}
          placeholder={stored ? t('form.storedSecret') : undefined} onChange={editSecret} /></label>
      </div>
    </details>
    <Button variant="primary" onClick={submit} disabled={!ready || saving || clientId.trim() === '' || (secret === '' && !stored)}>{t('setup.saveConnection')}</Button>
  </div>
  return <div className={css.form}>
    <label className={css.field}><span>{t('setup.apiKey')}</span><Input type="password" autoComplete="off" value={token}
      placeholder={initial.tokenRef === undefined ? undefined : t('form.storedSecret')} onChange={editToken} /></label>
    <Button variant="primary" onClick={submit} disabled={!ready || saving || token === ''}>{t('setup.saveKey')}</Button>
  </div>
}
