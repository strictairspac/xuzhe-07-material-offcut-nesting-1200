import type { Item, PartLabel, Snapshot } from '../core/types'

export const stations = ['装配一工位', '装配二工位', '封边工位', '包装工位']

export function createLabels(run: Snapshot, items: Item[]): PartLabel[] {
  const prefix = 'LB-' + run.id.replace(/-/g, '').slice(0, 4).toUpperCase()
  return run.result.findings.filter(finding => finding.tone === 'good').map((finding, index) => {
    const item = items.find(entry => entry.id === finding.id)
    const code = prefix + '-' + String(index + 1).padStart(2, '0')
    return {
      runId: run.id, partId: finding.id, name: finding.title,
      group: item?.group.trim() || '（原记录已删）',
      base: code, code, voided: [], status: 'unclaimed',
    }
  })
}
