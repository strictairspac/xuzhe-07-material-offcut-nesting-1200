import { meta } from './workspace'
import { createLabels } from '../domain/labels'
import type { State } from './types'

const key = meta.slug + ':workspace:v1'

export function readState(): State | undefined {
  try {
    const data = JSON.parse(localStorage.getItem(key) ?? 'null')
    if (!data || !Array.isArray(data.items) || !Array.isArray(data.runs) || !Array.isArray(data.handoffs)) return
    if (!['operator', 'reviewer', 'reader'].includes(data.role)) return
    data.labels = Array.isArray(data.labels) ? data.labels : []
    data.scans = Array.isArray(data.scans) ? data.scans : []
    data.rejections = Array.isArray(data.rejections) ? data.rejections : []
    data.reprints = Array.isArray(data.reprints) ? data.reprints : []
    for (const handoff of data.handoffs) {
      if (data.labels.some((label: State['labels'][number]) => label.runId === handoff.runId)) continue
      const run = data.runs.find((entry: State['runs'][number]) => entry.id === handoff.runId)
      if (run) data.labels = [...data.labels, ...createLabels(run, data.items)]
    }
    return data
  } catch {
    return undefined
  }
}

export function writeState(state: State) {
  try {
    localStorage.setItem(key, JSON.stringify(state))
    return ''
  } catch {
    return '浏览器无法保存本次更改，请释放存储空间后重试，或先导出交接凭证。'
  }
}
