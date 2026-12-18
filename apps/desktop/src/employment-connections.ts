/** User-only connection configuration; secrets remain in the shared credential store, never in profile YAML. @module */
import { ApplyOperationError } from './employment-errors.ts'
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'
import { randomUUID } from 'node:crypto'
import { Document, isMap, isSeq, parseDocument } from 'yaml'

/**
 * Update public connection fields without replacing other user settings or YAML expressions.
 * @param path - User profile patch file.
 * @param rows - Provider row IDs and public configuration values.
 */
export function saveEmploymentConnectionConfig(
  path: string, rows: readonly { id: string; config: Readonly<Record<string, string>> }[],
): void {
  const document = existsSync(path) ? parseDocument(readFileSync(path, 'utf8')) : new Document([])
  if (document.errors.length > 0 || !isSeq(document.contents)) throw new ApplyOperationError('APPLY_CONNECTION_CONFIG_REQUIRES_SEQUENCE')
  for (const change of rows) {
    let row = document.contents.items.find(item => isMap(item) && item.get('id') === change.id)
    if (row === undefined) {
      row = document.createNode({ id: change.id, config: change.config })
      document.contents.add(row)
    } else {
      if (!isMap(row)) throw new ApplyOperationError('APPLY_CONNECTION_CONFIG_UNSUPPORTED')
      if (row.get('config') === undefined) row.set('config', document.createNode({}))
      const config = row.get('config', true)
      if (!isMap(config)) throw new ApplyOperationError('APPLY_CONNECTION_CONFIG_EXPRESSION_REQUIRES_MANUAL_EDIT')
      for (const [key, value] of Object.entries(change.config)) config.set(key, value)
    }
  }
  mkdirSync(dirname(path), { recursive: true, mode: 0o700 })
  const temporary = `${path}.${randomUUID()}.tmp`
  writeFileSync(temporary, document.toString(), { mode: 0o600 })
  renameSync(temporary, path)
}
