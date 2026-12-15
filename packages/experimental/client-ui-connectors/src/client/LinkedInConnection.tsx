/** LinkedIn setup uses Unipile User MCP and the shared OAuth account controls. */
import { useCallback, useEffect, type ReactNode } from 'react'
import { Button } from '@deepseek-ai/dsh-client-ui-primitives/client'
import type { InjectFace, PropsLocale, PropsRenderFactories, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots/client'
import type {} from '@deepseek-ai/dsh-client-ui-connector-account/client'
import type { CustomServersFace } from './custom-servers-store.ts'
import { ConnectorLogo } from './ConnectorLogo.tsx'
import { presetDraft } from './integration-presets.ts'
import linkedin from './assets/linkedin.svg'
import css from './LinkedInConnection.module.css'

/** LinkedIn page inputs share the catalogue's Host-backed server state. */
export type LinkedInConnectionProps = PropsRuntime<'connectors.linkedin'> & PropsRenderFactories
  & PropsLocale<'connectors'> & InjectFace<CustomServersFace>

/**
 * Enable the Unipile server and expose its actual OAuth status, sign-in and connection test.
 * LinkedIn account linking remains in Unipile's account portal; an MCP grant alone does not establish it.
 * @param props - server state, locale, account factory and catalogue navigation.
 * @returns the LinkedIn connection page with recoverable setup and transport failures.
 */
export function LinkedInConnection(props: LinkedInConnectionProps): ReactNode {
  const { t, ensure, save, setEnabled, probe, setView, renderFactorySlot } = props
  const state = props.useCustomServers(snapshot => snapshot)
  const server = state.servers.find(item => item.name === 'linkedin')
  const running = server?.state === 'on'
  const result = state.probes.linkedin
  let resultText: string | undefined
  if (result?.status === 'passed') resultText = t('custom.probePassed', { count: String(result.tools) })
  else if (result?.status === 'failed') resultText = t('custom.probeFailed', { message: result.message })
  else if (result?.status === 'running') resultText = t('custom.probing')
  useEffect(() => { ensure() }, [ensure])
  const enable = useCallback((): void => {
    if (server === undefined) void save(presetDraft('linkedin'))
    else setEnabled(server.id, true)
  }, [save, server, setEnabled])
  const settings = useCallback((): void => {
    if (server !== undefined) setView({ kind: 'server', id: server.id })
  }, [server, setView])
  const test = useCallback((): void => { probe('linkedin') }, [probe])
  return <article className={css.page} data-linkedin-connection>
    <header className={css.header}><ConnectorLogo id="linkedin" src={linkedin} /><div>
      <h1>{t('linkedin.title')}</h1><p>{t('linkedin.description')}</p>
    </div></header>
    {state.status === 'idle' || state.status === 'loading' ? <p role="status">{t('catalogue.loading')}</p> : null}
    {state.status === 'error' || state.status === 'unavailable' ? <p className={css.notice} role="alert">
      {t('custom.loadFailed')}
      {state.status === 'error' ? <Button variant="ghost" size="sm" onClick={props.retry}>{t('retry')}</Button> : null}
    </p> : null}
    {state.failure !== undefined ? <p className={css.notice} role="alert">
      {state.failure.kind === 'conflict' ? t('custom.conflict') : t('custom.refused', { message: state.failure.message })}
      <Button variant="ghost" size="sm" onClick={props.dismissFailure}>{t('close')}</Button>
    </p> : null}
    <section><h2>{t('linkedin.connection')}</h2><p>{t('linkedin.instructions')}</p>
      {server === undefined || server.state === 'off' ? <Button variant="primary" onClick={enable} disabled={state.status !== 'ready' || state.saving}>
        {t(server === undefined ? 'linkedin.enable' : 'linkedin.resume')}
      </Button> : null}
      {server?.state === 'failed' ? <p role="alert">{t('custom.failed', { message: server.error })}</p> : null}
      {running && server.raw?.oauth !== undefined
        ? renderFactorySlot('connector.account', { account: 'mcp:linkedin', presentation: 'section' }) : null}
      {running && server.raw?.oauth === undefined ? <p role="alert">{t('linkedin.needsOAuth')}</p> : null}
      {server !== undefined ? <div className={css.actions}>
        <Button variant="ghost" size="sm" onClick={settings}>{t('linkedin.settings')}</Button>
        {running ? <Button variant="outline" size="sm" onClick={test} disabled={result?.status === 'running'}>{t('custom.probe')}</Button> : null}
      </div> : null}
      {result !== undefined ? <p role={result.status === 'failed' ? 'alert' : 'status'}>
        {resultText}
      </p> : null}
    </section>
    <section><h2>{t('linkedin.linkTitle')}</h2><p>{t('linkedin.linkInstructions')}</p>
      <a href="https://dashboardv2.unipile.com" target="_blank" rel="noopener noreferrer">{t('linkedin.dashboard')}</a>
      <a href="https://developer.unipile.com/v2.0/docs/user-mcp" target="_blank" rel="noopener noreferrer">{t('linkedin.guide')}</a>
    </section>
  </article>
}
