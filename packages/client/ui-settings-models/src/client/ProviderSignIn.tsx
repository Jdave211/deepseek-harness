/** Account sign-in modal; prompts belong to this settings surface and are cancelled on close. */
import { useEffect, useRef, useState } from 'react'
import { Button, Modal } from '@deepseek-ai/dsh-client-ui-primitives/client'
import type { ProviderSignInView, ProviderSignInId } from '@deepseek-ai/dsh-api-settings-controller/types'
import type { ProviderRow } from './store.ts'
import type { ModelsOperations } from './operations.ts'
import type { en } from './locales.ts'
import css from './ModelsSection.module.css'

/**
 * Render the installed provider's OAuth interaction, then enable its catalog profile.
 * @param props - provider, safe Host operations, optional API-key fallback and completion callbacks.
 * @returns the account connection dialog.
 */
export function ProviderSignIn({ row, operations, t, onClose, onAuthorized, apiKeyAvailable, onUseApiKey }: {
  row: ProviderRow
  operations: ModelsOperations
  t: (key: keyof typeof en) => string
  onClose: () => void
  onAuthorized: () => void
  apiKeyAvailable?: boolean
  onUseApiKey?: () => void
}) {
  const [view, setView] = useState<ProviderSignInView>()
  const [answer, setAnswer] = useState('')
  const [failed, setFailed] = useState(false)
  const callbacks = useRef({ onAuthorized })
  callbacks.current = { onAuthorized }
  useEffect(() => {
    const auth = operations.providerSignIn
    if (auth === undefined) { setFailed(true); return }
    let active = true
    const isActive = (): boolean => active
    let id: ProviderSignInId | undefined
    let timer: ReturnType<typeof setTimeout> | undefined
    const receive = async (next: ProviderSignInView): Promise<void> => {
      if (!isActive()) { await auth.cancel(next.id); return }
      id = next.id
      setView(next)
      if (next.status === 'authorized') {
        const written = row.configured ? { kind: 'written' as const } : await operations.writeSettings(row.entry.settingsNs, [{ op: 'set', path: [...row.entry.settingsPath], value: {} }], undefined)
        if (!isActive()) return
        if (written.kind !== 'written') { setFailed(true); return }
        callbacks.current.onAuthorized()
      } else if (next.status === 'failed' || next.status === 'cancelled') setFailed(true)
      else timer = setTimeout(() => { void auth.read(next.id).then(receive).catch(() => { if (isActive()) setFailed(true) }) }, 500)
    }
    void auth.begin(row.entry.provider).then(receive).catch(() => { if (isActive()) setFailed(true) })
    return () => {
      active = false
      clearTimeout(timer)
      if (id !== undefined) void auth.cancel(id).catch(() => { /* The host expires disconnected attempts after fifteen minutes. */ })
    }
  }, [operations, row])
  useEffect(() => { setAnswer('') }, [view?.prompt?.id])
  const prompt = view?.prompt
  const promptInputType = prompt?.kind === 'secret' ? 'password' : 'text'
  return <Modal open onClose={onClose} title={t('provider.signIn.title')} closeLabel={t('close')}>
    <div className={css['signInContent']}>
      <h3>{t('provider.signIn.title')}</h3>
      {failed ? <p role="alert">{t('provider.signIn.failed')}</p> : <p role="status">{view?.notice?.message ?? t('provider.signIn.waiting')}</p>}
      {view?.notice?.url !== undefined && <a href={view.notice.url} target="_blank" rel="noopener noreferrer">{t('provider.signIn.open')}</a>}
      {view?.notice?.code !== undefined && <code>{view.notice.code}</code>}
      {prompt !== undefined && <form onSubmit={(event) => {
        event.preventDefault()
        /* v8 ignore next -- the form renders only while `view` carries this prompt */
        if (view === undefined) return
        const value = answer
        setAnswer('')
        void operations.providerSignIn?.answer(view.id, prompt.id, value).catch(() => { setFailed(true) })
      }}><label>{prompt.message}
          {prompt.kind === 'select' ? <select className={`${css['input']} ${css['selectInput']}`} value={answer} onChange={(event) => { setAnswer(event.target.value) }}>
            <option value="" />{prompt.options?.map(option => <option key={option.id} value={option.id}>{option.label}</option>)}
          </select> : <input type={promptInputType} value={answer} placeholder={prompt.placeholder}
            autoComplete="off" onChange={(event) => { setAnswer(event.target.value) }} />}
        </label><Button type="submit" disabled={answer === ''}>{t('provider.signIn.continue')}</Button></form>}
      {apiKeyAvailable === true && onUseApiKey !== undefined
        ? <Button variant="outline" onClick={onUseApiKey}>{t('provider.signIn.useApiKey')}</Button>
        : null}
      <Button variant="outline" onClick={onClose}>{t('cancel')}</Button>
    </div>
  </Modal>
}
