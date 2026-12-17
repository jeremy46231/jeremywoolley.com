const partsFormats = new Map()
const numberFormat = new Intl.NumberFormat('en')

export function zonedParts(epochMs, timeZone) {
  let format = partsFormats.get(timeZone)
  if (!format) {
    format = new Intl.DateTimeFormat('en-US', {
      timeZone,
      hourCycle: 'h23',
      year: 'numeric',
      month: 'numeric',
      day: 'numeric',
      hour: 'numeric',
      minute: 'numeric',
      second: 'numeric',
    })
    partsFormats.set(timeZone, format)
  }
  const parts = {}
  for (const { type, value } of format.formatToParts(epochMs)) {
    parts[type] = Number(value)
  }
  return parts
}

export function ageOn(epochMs, birth, timeZone) {
  const { year, month, day } = zonedParts(epochMs, timeZone)
  const beforeBirthday =
    month < birth.month || (month === birth.month && day < birth.day)
  return year - birth.year - (beforeBirthday ? 1 : 0)
}

const hourEmojis = [...'🕛🕐🕑🕒🕓🕔🕕🕖🕗🕘🕙🕚']
const halfHourEmojis = [...'🕧🕜🕝🕞🕟🕠🕡🕢🕣🕤🕥🕦']

export function clockEmoji(epochMs, timeZone) {
  const { hour, minute, second } = zonedParts(epochMs, timeZone)
  const millisecond = ((epochMs % 1000) + 1000) % 1000
  const msOfDay = ((hour * 60 + minute) * 60 + second) * 1000 + millisecond
  const halfHours = Math.floor((msOfDay + 900_000) / 1_800_000) % 48
  const emojis = halfHours % 2 ? halfHourEmojis : hourEmojis
  return emojis[Math.floor(halfHours / 2) % 12]
}

export function dayDifference(epochMs, timeZone) {
  const zoned = zonedParts(epochMs, timeZone)
  const local = new Date(epochMs)
  const zonedDay = Date.UTC(zoned.year, zoned.month - 1, zoned.day)
  const localDay = Date.UTC(
    local.getFullYear(),
    local.getMonth(),
    local.getDate()
  )
  return Math.round((zonedDay - localDay) / 86_400_000)
}

function addLocalDays(epochMs, days) {
  const date = new Date(epochMs)
  date.setDate(date.getDate() + days)
  return date.getTime()
}

function roundLocalDays(fromMs, toMs) {
  let days = Math.floor((toMs - fromMs) / 86_400_000)
  while (addLocalDays(fromMs, days) > toMs) days--
  while (addLocalDays(fromMs, days + 1) <= toMs) days++
  const start = addLocalDays(fromMs, days)
  const end = addLocalDays(fromMs, days + 1)
  return 2 * (toMs - start) >= end - start ? days + 1 : days
}

export function formatAgo(fromMs, nowMs) {
  const elapsed = Math.max(0, nowMs - fromMs)
  let units
  if (nowMs > addLocalDays(fromMs, 3)) {
    units = [['day', roundLocalDays(fromMs, nowMs)]]
  } else if (elapsed > 300_000) {
    const minutes = Math.floor((elapsed + 30_000) / 60_000)
    units = [
      ['hour', Math.floor(minutes / 60)],
      ['minute', minutes % 60],
    ]
  } else {
    const seconds = Math.floor((elapsed + 500) / 1000)
    units = [
      ['minute', Math.floor(seconds / 60)],
      ['second', seconds % 60],
    ]
  }
  const text = units
    .filter(([, count]) => count)
    .map(
      ([unit, count]) =>
        `${numberFormat.format(count)} ${unit}${count === 1 ? '' : 's'}`
    )
    .join(', ')
  return text || '0 seconds'
}
