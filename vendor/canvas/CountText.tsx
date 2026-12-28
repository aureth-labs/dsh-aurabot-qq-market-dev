import React from 'react'
import NumberFlow from '@number-flow/react'
export const exactCount = new Intl.NumberFormat('zh-CN').format
const roll = { duration: 480, easing: 'cubic-bezier(.2,.8,.25,1)' }
const fade = { duration: 200, easing: 'ease-out' }

function Readout({ value, minDigits = 1, group = true }: {
  value: string | number | null | undefined
  minDigits?: number
  group?: boolean
}) {
  if (!NumberFlow) return <>{typeof value === 'number' ? group ? exactCount(value) : String(value).padStart(minDigits, '0') : value ?? '—'}</>
  const match = typeof value === 'string' ? /^([<>]?)(-?\d+)(\.\d+)?(K|M|B|%| KB| MB)?$/.exec(value) : null
  if (typeof value !== 'number' && !match) return <>{value ?? '—'}</>
  const n = match ? Number(match[2] + (match[3] ?? '')) : Number(value)
  if (!Number.isFinite(n) || Math.abs(n) > Number.MAX_SAFE_INTEGER) return <>{value}</>
  const precision = match?.[3]?.length ? match[3].length - 1 : 0
  return <NumberFlow value={n} locales="zh-CN" isolate respectMotionPreference title={String(value)}
    prefix={match?.[1] || undefined} suffix={match?.[4]}
    format={{ useGrouping: group, minimumIntegerDigits: minDigits, minimumFractionDigits: precision, maximumFractionDigits: Math.max(precision, 3) }}
    spinTiming={roll} transformTiming={roll} opacityTiming={fade} />
}
export const FlowNumber = NumberFlow ? React.memo(Readout) : Readout
