// @vitest-environment jsdom
/** Provider row marks: route and name resolution plus the theme-safe brand fill. */
import { cleanup, render } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { siAnthropic, siClaude, siDeepseek, siGithubcopilot, siOpenrouter } from 'simple-icons'
import { ProviderMark, markFill, providerMark } from '../src/client/ProviderMark.tsx'

afterEach(cleanup)

describe('provider mark mapping', () => {
  it('resolves installed provider routes', () => {
    expect(providerMark('deepseek', 'DeepSeek')).toBe(siDeepseek)
    expect(providerMark('anthropic', 'Anthropic')).toBe(siAnthropic)
    expect(providerMark('claude-agent', 'Claude Agent')).toBe(siClaude)
    expect(providerMark('github-copilot', 'GitHub Copilot')).toBe(siGithubcopilot)
    expect(providerMark('openrouter', 'OpenRouter')).toBe(siOpenrouter)
  })

  it('falls back to the display name for a hand-declared route', () => {
    expect(providerMark('team-gateway', 'GitHub Copilot')).toBe(siGithubcopilot)
  })

  it('keeps routes without artwork on the neutral provider glyph', () => {
    expect(providerMark('team-gateway', 'Team Gateway')).toBeUndefined()
    expect(providerMark('openai', 'OpenAI')).toBeUndefined()
    expect(providerMark('groq', 'Groq')).toBeUndefined()
  })

  it('uses a brand fill only where it reads on both themes', () => {
    expect(markFill(siDeepseek)).toBe(`#${siDeepseek.hex}`)
    expect(markFill(siClaude)).toBe(`#${siClaude.hex}`)
    // Near-black marks and a neutral gray mark follow the label color instead.
    expect(markFill(siAnthropic)).toBeUndefined()
    expect(markFill(siOpenrouter)).toBeUndefined()
  })
})

describe('ProviderMark', () => {
  it('draws the catalog artwork at the row size', () => {
    const { container } = render(<ProviderMark provider="deepseek" displayName="DeepSeek" />)
    const svg = container.querySelector('svg')
    expect(svg?.getAttribute('width')).toBe('18')
    expect(container.querySelector('path')?.getAttribute('d')).toBe(siDeepseek.path)
  })

  it('keeps a monochrome mark on the current label color', () => {
    const { container } = render(<ProviderMark provider="anthropic" displayName="Anthropic" />)
    const mark = container.querySelector('span')
    expect(mark?.getAttribute('style')).toBeNull()
  })

  it('draws a neutral glyph for an unknown provider', () => {
    const { container } = render(<ProviderMark provider="team-gateway" displayName="Team Gateway" />)
    expect(container.querySelector('svg')).toBeTruthy()
    expect(container.querySelector('span')?.getAttribute('style')).toBeNull()
  })
})
