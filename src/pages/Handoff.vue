<script setup lang="ts">
import { computed, reactive, ref } from 'vue'
import { exportHandoff } from '../core/exports'
import { meta, rowTime } from '../core/workspace'
import { stations } from '../domain/labels'
import { useWorkspace, workspace } from '../store'
import ResultPanel from '../components/ResultPanel.vue'
import SectionHead from '../components/SectionHead.vue'

const app = useWorkspace()
const selected = ref('')
const note = ref('')
const error = ref('')
const run = computed(() => app.state.runs.find(row => row.id === selected.value) ?? app.state.runs[0])
const signed = computed(() => app.state.handoffs.find(item => item.runId === run.value?.id))
function choose(id: string) {
  selected.value = id
  note.value = ''
  error.value = ''
}

const query = ref('')
const labels = computed(() => app.state.labels.filter(label => label.runId === run.value?.id))
const claimedCount = computed(() => labels.value.filter(label => label.status === 'claimed').length)
const filteredLabels = computed(() => {
  const key = query.value.trim().toLowerCase()
  if (!key) return labels.value
  return labels.value.filter(label => [label.name, label.group, label.code, label.base, label.station ?? '', ...label.voided].join(' ').toLowerCase().includes(key))
})
const filteredRejections = computed(() => {
  const key = query.value.trim().toLowerCase()
  if (!key) return app.state.rejections
  return app.state.rejections.filter(row => [row.part, row.code, row.station, row.reason].join(' ').toLowerCase().includes(key))
})
function claimTime(label: { claimedAt?: string }) {
  return label.claimedAt ? rowTime(label.claimedAt) : ''
}

const requests = reactive<Record<string, string>>({})
const reprintError = ref('')
function reprint(partId: string) {
  if (!run.value) return
  const key = run.value.id + ':' + partId
  requests[key] ??= crypto.randomUUID()
  reprintError.value = workspace.reprint(run.value.id, partId, requests[key])
  if (!reprintError.value) delete requests[key]
}

const scanCode = ref('')
const scanStation = ref(stations[0])
const scanError = ref('')
const mergeError = ref('')
const mergeNote = ref('')
const activeCodes = computed(() => app.state.labels.filter(label => label.status === 'unclaimed').map(label => label.code))
function fill(code: string) {
  scanCode.value = code
  scanError.value = ''
}
function addScan() {
  scanError.value = workspace.scan(scanCode.value, scanStation.value)
  mergeNote.value = ''
  if (!scanError.value) scanCode.value = ''
}
function dropScan(id: string) {
  scanError.value = workspace.dropScan(id)
}
function merge() {
  const pending = app.state.scans.length
  const claimed = app.state.labels.filter(label => label.status === 'claimed').length
  const rejected = app.state.rejections.length
  mergeError.value = workspace.mergeScans()
  if (mergeError.value) {
    mergeNote.value = ''
  } else {
    const taken = app.state.labels.filter(label => label.status === 'claimed').length - claimed
    mergeNote.value = `已合并 ${pending} 条扫码：新领走 ${taken} 件，拒收 ${app.state.rejections.length - rejected} 条。`
  }
}
</script>

<template>
  <main>
    <SectionHead :title="meta.modules[3]" hint="检查输入快照和演算结论，签发并导出交接凭证。" />
    <template v-if="run">
      <div class="work-grid">
        <div class="result-stack">
          <section class="panel"><h2>演算历史</h2><div class="run-list">
            <button v-for="row in app.state.runs" :key="row.id" class="run-choice" :aria-pressed="run.id === row.id" @click="choose(row.id)">
              <strong>{{ row.scenario }}</strong><small>{{ rowTime(row.at) }} · {{ row.inputs.length }} 条输入</small>
            </button>
          </div></section>
          <section class="panel">
            <div class="actions"><h2>交接凭证</h2><StatusPill :tone="signed ? 'good' : 'neutral'">{{ signed ? '已签发' : '待签发' }}</StatusPill></div>
            <p v-if="signed" class="signed-note">{{ signed.note }}<br /><small>{{ rowTime(signed.at) }}</small></p>
            <label v-else class="field"><span>交接说明</span><textarea v-model="note" rows="3" :disabled="app.state.role !== 'reviewer'" /></label>
            <div class="actions action-row">
              <AppButton v-if="!signed" primary :disabled="app.state.role !== 'reviewer'" @click="error = workspace.sign(run.id, note)">{{ meta.handoff }}</AppButton>
              <AppButton :disabled="!signed || app.state.role === 'reader'" @click="exportHandoff(run, signed)">导出凭证</AppButton>
            </div>
            <p v-if="error" class="feedback" role="alert">{{ error }}</p>
            <p v-if="!signed && app.state.role !== 'reviewer'">请切换到复核员签发。</p>
          </section>
        </div>
        <ResultPanel :result="run.result" />
      </div>
      <div v-if="signed" class="handoff-grid">
        <div class="result-stack">
          <section class="panel">
            <div class="actions"><h2>零件标签</h2><StatusPill tone="neutral">{{ claimedCount }} / {{ labels.length }} 已领</StatusPill></div>
            <p>签发时按原单逐件出签，此后记录分组再改也照原单。未领件可补打换号，旧签即废。</p>
            <label class="field query-field"><span>查找零件 / 编号 / 工位</span><input v-model="query" placeholder="输入名称、标签编号或工位" /></label>
            <div class="table-scroll"><table>
              <thead><tr><th>零件</th><th>标签编号</th><th>状态</th><th>领用工位</th><th>操作</th></tr></thead>
              <tbody>
                <tr v-for="label in filteredLabels" :key="label.partId">
                  <td><strong>{{ label.name }}</strong><br /><small>{{ label.group }}</small></td>
                  <td>
                    <code class="label-code">{{ label.code }}</code> <small>第 {{ label.voided.length + 1 }} 版</small>
                    <template v-if="label.voided.length"><br /><small>已作废：<button v-for="old in label.voided" :key="old" class="code-link" @click="fill(old)">{{ old }}</button></small></template>
                  </td>
                  <td><StatusPill :tone="label.status === 'claimed' ? 'good' : 'neutral'">{{ label.status === 'claimed' ? '已领走' : '待领' }}</StatusPill></td>
                  <td><template v-if="label.station">{{ label.station }}<br /><small>{{ claimTime(label) }}</small></template><span v-else>—</span></td>
                  <td class="row-actions">
                    <AppButton class="small-button" :disabled="label.status === 'claimed' || app.state.role === 'reader'" @click="reprint(label.partId)">补打换号</AppButton>
                    <AppButton class="small-button" :disabled="app.state.role === 'reader'" @click="fill(label.code)">填入扫码</AppButton>
                  </td>
                </tr>
                <tr v-if="!filteredLabels.length"><td colspan="5">没有匹配的标签。</td></tr>
              </tbody>
            </table></div>
            <p v-if="reprintError" class="feedback" role="alert">{{ reprintError }}</p>
          </section>
          <section class="panel">
            <h2>拒收记录</h2>
            <div v-if="filteredRejections.length" class="table-scroll"><table>
              <thead><tr><th>时间</th><th>编号</th><th>零件</th><th>工位</th><th>拒收原因</th></tr></thead>
              <tbody><tr v-for="row in filteredRejections" :key="row.id">
                <td>{{ rowTime(row.at) }}</td><td><code class="label-code">{{ row.code }}</code></td><td>{{ row.part }}</td><td>{{ row.station }}</td><td>{{ row.reason }}</td>
              </tr></tbody>
            </table></div>
            <p v-else>暂无拒收记录。</p>
          </section>
        </div>
        <section class="panel">
          <div class="actions"><h2>工位扫码</h2><StatusPill :tone="app.state.scans.length ? 'warn' : 'neutral'">{{ app.state.scans.length }} 条待合并</StatusPill></div>
          <p>离线先记下扫码，联网合并后才算领走；关掉页面，没合并的扫码仍然保留。</p>
          <form class="form-grid" novalidate @submit.prevent="addScan">
            <label class="field"><span>工位</span>
              <input v-model="scanStation" list="station-list" :disabled="app.state.role === 'reader'" />
              <datalist id="station-list"><option v-for="station in stations" :key="station" :value="station" /></datalist>
            </label>
            <label class="field"><span>标签编号</span>
              <input v-model="scanCode" list="code-list" placeholder="扫码录入，或点标签行填入" :disabled="app.state.role === 'reader'" />
              <datalist id="code-list"><option v-for="code in activeCodes" :key="code" :value="code" /></datalist>
            </label>
            <div class="actions"><AppButton primary type="submit" :disabled="app.state.role === 'reader'">记下扫码</AppButton></div>
            <p v-if="scanError" class="feedback" role="alert">{{ scanError }}</p>
          </form>
          <ul v-if="app.state.scans.length" class="scan-list">
            <li v-for="entry in app.state.scans" :key="entry.id">
              <div><code class="label-code">{{ entry.code }}</code><br /><small>{{ entry.station }} · {{ rowTime(entry.at) }}</small></div>
              <button class="code-link" :disabled="app.state.role === 'reader'" @click="dropScan(entry.id)">移除</button>
            </li>
          </ul>
          <div class="actions action-row">
            <AppButton primary :disabled="!app.state.scans.length || app.state.role === 'reader'" @click="merge">联网合并</AppButton>
          </div>
          <p v-if="mergeError" class="feedback" role="alert">{{ mergeError }}</p>
          <p v-if="mergeNote" class="merge-note">{{ mergeNote }}</p>
        </section>
      </div>
    </template>
    <section v-else class="empty">暂无结果。<RouterLink class="app-link" to="/workbench">前往{{ meta.modules[2] }}</RouterLink></section>
  </main>
</template>
