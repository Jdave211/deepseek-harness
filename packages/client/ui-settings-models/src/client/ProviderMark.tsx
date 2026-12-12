/**
 * Brand marks for provider rows. The mapping stays here, beside the rows that
 * use it, rather than in the shared icon library: provider routes are settings
 * data, and an unknown or hand-declared route keeps the neutral provider glyph.
 */
import type { ReactNode } from 'react'
import { IconPlugOutlineMedium } from '@deepseek-ai/dsh-client-ui-primitives/client'
import {
  siAlibabacloud,
  siAnthropic,
  siBytedance,
  siClaude,
  siCloudflare,
  siDeepseek,
  siGithub,
  siGithubcopilot,
  siGoogle,
  siGooglecloud,
  siGooglegemini,
  siHuggingface,
  siKimi,
  siMeta,
  siMinimax,
  siMistralai,
  siMoonshotai,
  siNvidia,
  siOllama,
  siOpencode,
  siOpenrouter,
  siPerplexity,
  siQwen,
  siReplicate,
  siVercel,
  siXiaomi,
} from 'simple-icons'
import type { SimpleIcon } from 'simple-icons'
import css from './ProviderMark.module.css'

/** Provider route id to mark. Ids follow the installed pi-ai provider catalog. */
const PROVIDER_MARKS: Readonly<Record<string, SimpleIcon>> = {
  anthropic: siAnthropic,
  'claude-agent': siClaude,
  'github-copilot': siGithubcopilot,
  openrouter: siOpenrouter,
  'vercel-ai-gateway': siVercel,
  deepseek: siDeepseek,
  'deepseek-official': siDeepseek,
  'deepseek-account': siDeepseek,
  google: siGooglegemini,
  'google-vertex': siGooglecloud,
  mistral: siMistralai,
  perplexity: siPerplexity,
  moonshotai: siMoonshotai,
  'moonshotai-cn': siMoonshotai,
  'kimi-coding': siKimi,
  ollama: siOllama,
  replicate: siReplicate,
  qwen: siQwen,
  'qwen-token-plan': siQwen,
  'qwen-token-plan-cn': siQwen,
  'qwen-token-plan-individual': siQwen,
  'qwen-token-plan-individual-cn': siQwen,
  'alibaba-cloud': siAlibabacloud,
  bytedance: siBytedance,
  minimax: siMinimax,
  'minimax-cn': siMinimax,
  'cloudflare-ai-gateway': siCloudflare,
  'cloudflare-workers-ai': siCloudflare,
  nvidia: siNvidia,
  huggingface: siHuggingface,
  xiaomi: siXiaomi,
  'xiaomi-token-plan-ams': siXiaomi,
  'xiaomi-token-plan-cn': siXiaomi,
  'xiaomi-token-plan-sgp': siXiaomi,
  meta: siMeta,
  opencode: siOpencode,
  'opencode-go': siOpencode,
  github: siGithub,
}

/** Display-name aliases for routes whose id differs from the product people name. */
const NAME_MARKS: Readonly<Record<string, SimpleIcon>> = {
  anthropic: siAnthropic,
  claude: siClaude,
  'github copilot': siGithubcopilot,
  copilot: siGithubcopilot,
  google: siGooglegemini,
  gemini: siGooglegemini,
  'google vertex': siGoogle,
  deepseek: siDeepseek,
  openrouter: siOpenrouter,
  vercel: siVercel,
  'vercel ai gateway': siVercel,
  mistral: siMistralai,
  perplexity: siPerplexity,
  moonshot: siMoonshotai,
  kimi: siKimi,
  ollama: siOllama,
  qwen: siQwen,
  minimax: siMinimax,
  'meta ai': siMeta,
  opencode: siOpencode,
}

/** Combine 8-bit channels into one 0..1 relative luminance. */
function luminance(hex: string): number {
  const channels = [0, 2, 4].map(offset => Number.parseInt(hex.slice(offset, offset + 2), 16) / 255)
  const [r = 0, g = 0, b = 0] = channels
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

/** Saturation of an 8-bit brand color, used to keep neutral marks monochrome. */
function saturation(hex: string): number {
  const channels = [0, 2, 4].map(offset => Number.parseInt(hex.slice(offset, offset + 2), 16))
  const max = Math.max(...channels)
  const min = Math.min(...channels)
  return max === 0 ? 0 : (max - min) / max
}

/**
 * The brand fill a mark may use on both themes.
 * @param icon - the catalog mark.
 * @returns the brand hex when it is saturated and mid-luminance, else undefined for currentColor.
 */
export function markFill(icon: SimpleIcon): string | undefined {
  const level = luminance(icon.hex)
  return saturation(icon.hex) >= 0.22 && level >= 0.2 && level <= 0.78 ? `#${icon.hex}` : undefined
}

/**
 * Resolve the mark for one provider route.
 * @param provider - settings route id, such as `anthropic` or `github-copilot`.
 * @param displayName - human-facing name, used when the route id has no entry.
 * @returns the mark, or undefined for a route this package does not know.
 */
export function providerMark(provider: string, displayName: string): SimpleIcon | undefined {
  return PROVIDER_MARKS[provider.toLowerCase()]
    ?? NAME_MARKS[displayName.trim().toLowerCase()]
}

/** Props for the leading provider mark. */
export interface ProviderMarkProps {
  /** Settings route id. */
  provider: string
  /** Human-facing provider name. */
  displayName: string
}

/**
 * Render a provider's brand mark, or the neutral provider glyph.
 * @param props - provider identity from the joined directory row.
 * @returns the leading mark node.
 */
export function ProviderMark({ provider, displayName }: ProviderMarkProps): ReactNode {
  const icon = providerMark(provider, displayName)
  if (icon === undefined) {
    return (
      <span className={css.mark} aria-hidden>
        <IconPlugOutlineMedium size={16} />
      </span>
    )
  }
  const fill = markFill(icon)
  return (
    <span className={css.mark} aria-hidden style={fill === undefined ? undefined : { color: fill }}>
      <svg width={18} height={18} viewBox="0 0 24 24" fill="currentColor" xmlns="http://www.w3.org/2000/svg">
        <path d={icon.path} />
      </svg>
    </span>
  )
}
