import { fields, seedRecords } from '../domain/records'
import { controls } from '../domain/controls'
import { createLabels } from '../domain/labels'
import { readState, writeState } from './storage'
import { createSnapshot } from './snapshots'
import { validateFields } from './validation'
import type { Item, Parameters, Role, State } from './types'

export function createWorkspace() {
  let current: State = readState() ?? {
    items: structuredClone(seedRecords), runs: [], handoffs: [], role: 'operator',
    labels: [], scans: [], rejections: [], reprints: [],
  }
  const observers = new Set<() => void>()

  function commit(next: State) {
    const error = writeState(next)
    if (!error) {
      current = next
      for (const refresh of observers) refresh()
    }
    return error
  }

  return {
    state: () => current,
    subscribe(refresh: () => void) {
      observers.add(refresh)
      return () => { observers.delete(refresh) }
    },
    role(role: Role) { return commit({ ...current, role }) },
    save(source: Item) {
      if (current.role !== 'operator') return '当前身份仅可查看原始记录。'
      const item = { ...source, name: source.name.trim(), group: source.group.trim(), values: { ...source.values } }
      if (!item.name || !item.group) return '请填写记录名称和分组。'
      const error = validateFields(fields, item.values)
      if (error) return error
      if (!item.id) return commit({ ...current, items: [...current.items, { ...item, id: crypto.randomUUID() }] })
      return commit({ ...current, items: current.items.map(existing => existing.id === item.id ? item : existing) })
    },
    remove(id: string) {
      if (current.role !== 'operator') return '当前身份仅可查看原始记录。'
      return commit({ ...current, items: current.items.filter(item => item.id !== id) })
    },
    run(parameters: Parameters, scenario: string, selected: string[]) {
      if (current.role === 'reader') return '访客仅可查看已有结论。'
      const items = current.items.filter(item => selected.includes(item.id))
      if (!items.length) return '请至少选择一条记录。'
      const error = validateFields(controls, parameters)
      if (error) return error
      try {
        const run = createSnapshot(items, parameters, scenario)
        return commit({ ...current, runs: [run, ...current.runs] })
      } catch {
        return '演算未完成，请检查当前输入和参数。'
      }
    },
    sign(runId: string, note: string) {
      if (current.role !== 'reviewer') return '请切换到复核员后签发。'
      if (!note.trim()) return '请填写交接说明。'
      const run = current.runs.find(entry => entry.id === runId)
      if (!run) return '这份演算记录已经不存在。'
      if (current.handoffs.some(handoff => handoff.runId === runId)) return '这份记录已签发。'
      const handoffs = [{ runId, at: new Date().toISOString(), note: note.trim() }, ...current.handoffs]
      return commit({ ...current, handoffs, labels: [...current.labels, ...createLabels(run, current.items)] })
    },
    scan(code: string, station: string) {
      if (current.role === 'reader') return '访客仅可查看已有结论。'
      const entry = { id: crypto.randomUUID(), code: code.trim().toUpperCase(), station: station.trim(), at: new Date().toISOString() }
      if (!entry.code) return '请填写标签编号。'
      if (!entry.station) return '请填写或选择工位。'
      return commit({ ...current, scans: [...current.scans, entry] })
    },
    dropScan(id: string) {
      if (current.role === 'reader') return '访客仅可查看已有结论。'
      return commit({ ...current, scans: current.scans.filter(entry => entry.id !== id) })
    },
    mergeScans() {
      if (current.role === 'reader') return '访客仅可查看已有结论。'
      if (!current.scans.length) return '没有待合并的扫码。'
      const at = new Date().toISOString()
      const labels = current.labels.map(label => ({ ...label, voided: [...label.voided] }))
      const rejections = [...current.rejections]
      for (const entry of current.scans) {
        const label = labels.find(item => item.code === entry.code)
        if (!label) {
          const voided = labels.find(item => item.voided.includes(entry.code))
          rejections.unshift({
            id: crypto.randomUUID(), code: entry.code, part: voided?.name ?? '未知零件', station: entry.station, at,
            reason: voided ? `旧签已作废，该件现行为 ${voided.code}` : '编号不存在，未找到对应标签。',
          })
          continue
        }
        if (label.status === 'claimed') {
          rejections.unshift({ id: crypto.randomUUID(), code: entry.code, part: label.name, station: entry.station, at, reason: `该件已由 ${label.station} 领走。` })
          continue
        }
        label.status = 'claimed'
        label.station = entry.station
        label.claimedAt = at
      }
      return commit({ ...current, labels, scans: [], rejections })
    },
    reprint(runId: string, partId: string, requestId: string) {
      if (current.role === 'reader') return '访客仅可查看已有结论。'
      if (current.reprints.some(entry => entry.requestId === requestId)) return ''
      const label = current.labels.find(item => item.runId === runId && item.partId === partId)
      if (!label) return '这张标签不存在。'
      if (label.status === 'claimed') return `该件已由 ${label.station} 领走，不再补打。`
      const code = `${label.base}-R${label.voided.length + 2}`
      const labels = current.labels.map(item => item === label ? { ...item, code, voided: [...item.voided, item.code] } : item)
      const reprints = [{ requestId, runId, partId, code, at: new Date().toISOString() }, ...current.reprints]
      return commit({ ...current, labels, reprints })
    },
  }
}

export const workspace = createWorkspace()
