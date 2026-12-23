import { useState, type KeyboardEvent } from 'react'
import { Button } from '@janusx/ui'
import { useTranslation } from 'react-i18next'
import styles from './InlinePreview.module.css'

const colors = ['var(--chart-blue)', 'var(--chart-teal)', 'var(--chart-gold)', 'var(--chart-purple)', 'var(--chart-rose)', 'var(--chart-cyan)']
interface Series { name: string; values: number[] }
interface Chart {
  type: 'bar' | 'line' | 'pie'
  title?: string
  labels: string[]
  series: Series[]
}

export function parseChart(source: string): Chart | null {
  try {
    const { type, title, data, labels = data?.labels, series = data?.datasets } = JSON.parse(source)
    if (type !== 'bar' && type !== 'line' && type !== 'pie') return null
    if (title !== undefined && (typeof title !== 'string' || title.length > 200)) return null
    if (!Array.isArray(labels) || !labels.length || labels.length > (type === 'pie' ? 24 : 200)
      || !labels.every(label => (typeof label === 'string' && label.length <= 100) || Number.isFinite(label))) return null
    const sets = series ?? [{ data }]
    if (!Array.isArray(sets) || !sets.length || sets.length > (type === 'pie' ? 1 : colors.length)) return null
    const result: Series[] = []
    for (const entry of sets) {
      const values = entry.data ?? entry.values
      const name = entry.name ?? entry.label ?? ''
      if (typeof name !== 'string' || name.length > 80 || !Array.isArray(values) || values.length !== labels.length
        || !values.every(v => Number.isFinite(v) && (v === 0 || (Math.abs(v) >= 1e-12 && Math.abs(v) <= 1e15)) && (type !== 'pie' || v >= 0))) return null
      result.push({ name, values })
    }
    if (type === 'pie' && !result[0].values.some(v => v > 0)) return null
    return { type, title, labels: labels.map(String), series: result }
  } catch { return null }
}

const format = Intl.NumberFormat(undefined, { maximumSignificantDigits: 5, notation: 'compact' })
function axis(values: number[]) {
  const min = Math.min(0, ...values)
  const max = Math.max(0, ...values)
  const rough = (max - min || 1) / 4
  const magnitude = 10 ** Math.floor(Math.log10(rough))
  const interval = [1, 2, 2.5, 5, 10].find(n => n * magnitude >= rough)! * magnitude
  const first = Math.floor(min / interval)
  const last = Math.ceil(max / interval) || (min === 0 ? 1 : 0)
  return Array.from({ length: last - first + 1 }, (_, i) => (first + i) * interval)
}
const color = (i: number) => colors[i] ?? `hsl(${(i * 137) % 360} 65% 55%)`

export function InlineChart({ chart }: { chart: Chart }) {
  const { t } = useTranslation('terminal')
  const { type, labels, series } = chart
  const [index, setIndex] = useState(0)
  const [hidden, setHidden] = useState<number[]>([])
  const count = labels.length
  const visible = series.map((_, i) => i).filter(i => !hidden.includes(i))
  const values = visible.flatMap(i => series[i].values)
  const ticks = axis(values)
  const low = ticks[0]
  const high = ticks[ticks.length - 1]
  const y = (v: number) => 189 - (v - low) / (high - low) * 170
  const step = 486 / count
  const x = (i: number) => 72 + (i + 0.5) * step
  const total = series[0].values.reduce((a, b) => a + b, 0)
  let offset = 0
  const pie = type === 'pie'
  const readout = visible.map(i => [series[i].name, series[i].values[index]].join(' ').trim()).join(' · ')
  function navigate(event: KeyboardEvent) {
    const { key } = event
    if (key === 'Home') setIndex(0)
    else if (key === 'End') setIndex(count - 1)
    else if (key === 'ArrowLeft' || key === 'ArrowDown') setIndex(Math.max(0, index - 1))
    else if (key === 'ArrowRight' || key === 'ArrowUp') setIndex(Math.min(count - 1, index + 1))
    else return
    event.preventDefault()
    event.stopPropagation()
  }
  return <div className={styles.chart}>
    {chart.title && <strong>{chart.title}</strong>}
    <div className={styles.readout}>{labels[index]} · {readout}
      {pie && ' (' + (series[0].values[index] / total * 100).toFixed(1) + '%)'}</div>
    <div role="slider" tabIndex={0} aria-label={chart.title || t('inline.chart')} aria-valuemin={1} aria-valuemax={count}
      aria-valuenow={index + 1} aria-valuetext={labels[index] + ' ' + readout} onKeyDown={navigate}>
      <svg viewBox="0 0 570 226" aria-hidden="true" className={styles.plot}>
        {pie ? series[0].values.map((v, i) => {
          const share = v / total * 100
          const start = offset
          offset += share
          return <circle key={i} cx="285" cy="113" r="79" pathLength="100" transform="rotate(-90 285 113)"
            fill="none" stroke={color(i)} strokeWidth={index === i ? 56 : 46} strokeDasharray={share + ' ' + (100 - share)}
            strokeDashoffset={-start} onPointerEnter={() => setIndex(i)} onClick={() => setIndex(i)} />
        }) : <>
          {ticks.map((v, i) => {
            return <g key={i}>
              <line x1={72} x2={558} y1={y(v)} y2={y(v)} stroke="currentColor" opacity=".15" />
              <text x={64} y={y(v) + 4} textAnchor="end">{format.format(v)}</text>
            </g>
          })}
          <line x1={x(index)} x2={x(index)} y1="14" y2="190" stroke="currentColor" opacity=".4" strokeDasharray="3 4" />
          {visible.map((id, slot) => {
            const data = series[id].values
            const width = Math.min(48, step * .78 / visible.length)
            return <g key={id} fill={color(id)}>
              {type === 'line' && <polyline fill="none" stroke={color(id)} strokeWidth="2.5"
                points={data.map((v, i) => x(i) + ',' + y(v)).join(' ')} />}
              {data.map((v, i) => type === 'bar'
                ? <rect key={i} x={x(i) + (slot - visible.length / 2) * width} width={width * .94}
                  y={Math.min(y(v), y(0))} height={Math.abs(y(v) - y(0))} opacity={index === i ? 1 : .72} rx="2" />
                : <circle key={i} cx={x(i)} cy={y(v)} r={index === i ? 5 : Math.min(3, step / 4)} />)}
            </g>
          })}
          {labels.map((label, i) => <g key={i}>
            {i % Math.ceil(count / 6) === 0 && <text x={x(i)} y={212} textAnchor="middle">{label.length > 6 ? label.slice(0, 5) + '…' : label}</text>}
            <rect x={x(i) - step / 2} y={0} width={step} height={226} fill="transparent"
              onPointerEnter={() => setIndex(i)} onClick={() => setIndex(i)} />
          </g>)}
        </>}
      </svg>
    </div>
    <div className={styles.legend}>
      {(pie ? labels : series.length > 1 ? series.map(s => s.name) : []).map((name, i) =>
        <Button key={i} variant="plain" size="small" aria-pressed={pie ? index === i : visible.includes(i)}
          disabled={!pie && visible.length === 1 && visible[0] === i}
          onClick={() => pie ? setIndex(i) : setHidden(hidden.includes(i) ? hidden.filter(n => n !== i) : [...hidden, i])}>
          <span style={{ backgroundColor: color(i) }} />{name || i + 1}
        </Button>)}
    </div>
  </div>
}
