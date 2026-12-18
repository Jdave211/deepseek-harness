/** Ordering and grouping for the settings section ledger. */
import type { SettingsSectionRow } from './shell-contract.ts'

/**
 * Navigation groups in display order. Registrations whose group is absent or
 * unknown collect in one trailing group, so a feature plugin keeps a reachable
 * page without editing this list.
 */
export const SETTINGS_NAV_GROUPS: readonly string[] = ['preferences', 'models', 'browser', 'about']

/** One known navigation group, or `undefined` for ungrouped and unknown groups. */
function navGroup(group: string | undefined): string | undefined {
  return group !== undefined && SETTINGS_NAV_GROUPS.includes(group) ? group : undefined
}

/** Rank of one navigation group; unknown groups sort after every known one. */
function groupRank(group: string | undefined): number {
  const index = group === undefined ? -1 : SETTINGS_NAV_GROUPS.indexOf(group)
  return index === -1 ? SETTINGS_NAV_GROUPS.length : index
}

/** Minimal registration shape needed to order General groups. */
interface OrderedGroupEntry {
  options: { order?: number | undefined }
}

/**
 * Compare two General group registrations by their declared order.
 * @param a - first registration.
 * @param b - second registration.
 * @returns a negative value when the first registration sorts first.
 */
export function compareGroupOrder(a: OrderedGroupEntry, b: OrderedGroupEntry): number {
  return (a.options.order ?? 0) - (b.options.order ?? 0)
}

/**
 * Compare two section rows by navigation group, then by declared order.
 * @param a - first row.
 * @param b - second row.
 * @returns a negative value when the first row sorts first.
 */
export function compareSectionOrder(a: SettingsSectionRow, b: SettingsSectionRow): number {
  return groupRank(navGroup(a.group)) - groupRank(navGroup(b.group)) || a.order - b.order
}

/** One rendered navigation group. */
export interface SettingsNavGroup {
  /** Group id, or `undefined` for the trailing ungrouped rows. */
  group: string | undefined
  rows: readonly SettingsSectionRow[]
}

/**
 * Group already sorted rows into their consecutive navigation groups.
 * @param rows - rows sorted by {@link compareSectionOrder}.
 * @returns one entry per group, in display order.
 */
export function groupSectionRows(rows: readonly SettingsSectionRow[]): SettingsNavGroup[] {
  const groups: SettingsNavGroup[] = []
  for (const row of rows) {
    const group = navGroup(row.group)
    const last = groups[groups.length - 1]
    if (last !== undefined && last.group === group) {
      groups[groups.length - 1] = { group, rows: [...last.rows, row] }
    } else {
      groups.push({ group, rows: [row] })
    }
  }
  return groups
}
