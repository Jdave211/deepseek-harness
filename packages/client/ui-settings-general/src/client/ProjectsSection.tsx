/** Projects page: the Workspaces registered on this Host. */
import type { ObservableSnapshot } from '@deepseek-ai/dsh-client-store'
import type { InjectFace, PropsLocale, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots/client'
import css from './GeneralSection.module.css'

/** One Workspace row the page lists. */
export interface ProjectRow {
  /** Workspace identity. */
  id: string
  /** Workspace display title. */
  title: string
  /** Canonical Host directory path. */
  path: string
}

/**
 * Project Workspace views into the rows the page lists.
 * @param items - Workspace views from the Workspace controller.
 * @returns one row per Workspace, in registry order.
 */
export function projectRows(items: readonly { workspaceId: unknown; title: string; path: string }[]): readonly ProjectRow[] {
  return items.map(item => ({ id: String(item.workspaceId), title: item.title, path: item.path }))
}

/** Injected Workspace snapshot bound by the renderer as `useProjects`. */
export interface ProjectsSectionInjected {
  hooks: { projects: ObservableSnapshot<readonly ProjectRow[]> }
}

/** Composed props: the section owner share, Workspace rows, and shell copy. */
export type ProjectsSectionProps =
  PropsRuntime<'settings.section'>
  & PropsLocale<'settings'>
  & InjectFace<ProjectsSectionInjected>

/**
 * Render the Workspaces registered on this Host.
 * @param props - the Workspace snapshot and shell copy.
 * @returns the Projects page.
 */
export function ProjectsSection({ useProjects, t }: ProjectsSectionProps) {
  const projects = useProjects(value => value)
  return (
    <div className={css.section}>
      <h2 className={css.title}>{t('projects.nav')}</h2>
      <p className={css.intro}>{t('projects.intro')}</p>
      <div className={css.card}>
        {projects.length === 0
          ? <p className={css.pageEmpty}>{t('projects.empty')}</p>
          : (
            <ul className={css.projectList}>
              {projects.map(project => (
                <li key={project.id} className={css.projectRow}>
                  <span className={css.projectTitle}>{project.title}</span>
                  <span className={css.projectPath} title={project.path}>{project.path}</span>
                </li>
              ))}
            </ul>
          )}
      </div>
    </div>
  )
}
