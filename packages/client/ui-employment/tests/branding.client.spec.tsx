// @vitest-environment jsdom
import { expect, it, vi } from 'vitest'
import { screen, cleanup } from '@testing-library/react'
import { SlotTestRuntime, syncedConfig } from '@deepseek-ai/dsh-client-test-runtime'
import { LocaleRuntime } from '@deepseek-ai/dsh-client-locale/client'
import type { PropsRenderSlots } from '@deepseek-ai/dsh-client-ui-slots/client'
import { apply, inject } from '../src/client/index.ts'

type FrameProps = PropsRenderSlots<'sidebar.brand.name' | 'sidebar.brand.mark' | 'conversation.hero.brand.mark'>
function Frame({ renderSlot }: FrameProps) {
  return <header>{renderSlot('sidebar.brand.name', {})}
    {renderSlot('sidebar.brand.mark', { size: 24 })}
    {renderSlot('conversation.hero.brand.mark', { size: 34 })}</header>
}

it('shows deployment identity in the real slot renderer and removes it on unload', async () => {
  const runtime = await SlotTestRuntime.create()
  try {
    runtime.ctx.provide('locale', new LocaleRuntime(runtime.ctx))
    runtime.ctx.provide('layout', { selectPanel: vi.fn() } as never)
    await runtime.root.declare({
      'sidebar.brand.name': { kind: 'single', scope: 'root' },
      'sidebar.brand.mark': { kind: 'single', scope: 'root' },
      'conversation.hero.brand.mark': { kind: 'single', scope: 'root' },
    } as never, Frame as never)
    const fiber = await runtime.mount({ apply, inject: [...inject] }, syncedConfig({ productName: 'Employment', monogram: 'E' }))
    runtime.renderRoot()
    expect(screen.getByText('Employment')).toBeTruthy()
    expect(screen.getAllByText('E')).toHaveLength(2)
    await fiber.dispose()
    expect(screen.queryByText('Employment')).toBeNull()
    const phraseFiber = await runtime.mount({ apply, inject: [...inject] }, syncedConfig({
      productName: 'the harness for your next role', monogram: '',
    }))
    runtime.renderRoot()
    expect(screen.getAllByText('the harness for your next role').length).toBeGreaterThan(0)
    expect(screen.queryByText('E')).toBeNull()
    expect(document.querySelector('[data-stone-mark]')).not.toBeNull()
    await phraseFiber.dispose()
  } finally {
    cleanup()
    await runtime.dispose()
  }
})
