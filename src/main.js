import { ageOn, clockEmoji, dayDifference, formatAgo } from '/time.js'

const ageElement = document.getElementById('age')
const yearElement = document.getElementById('year')
const clockElement = document.getElementById('clock')
const clockTimeElement = document.getElementById('clock-time')
const slackElement = document.getElementById('slack')
const slackStatusElement = document.getElementById('slack-status')
const musicElement = document.getElementById('music')
const musicStatusElement = document.getElementById('music-status')
const githubElement = document.getElementById('github')
const githubStatusElement = document.getElementById('github-status')

ageElement.textContent = ageOn(
  Date.now(),
  { year: 2008, month: 11, day: 14 },
  'America/Los_Angeles'
)
yearElement.textContent = new Date().getFullYear()

let clockOffset = 0
let clockSynced = false

function trueNow() {
  return Date.now() + clockOffset
}

function syncClock(serverTime) {
  const estimate = serverTime - Date.now()
  if (!clockSynced || estimate > clockOffset || estimate < clockOffset - 1000) {
    clockOffset = estimate
  }
  clockSynced = true
}

const easternClockFormat = new Intl.DateTimeFormat('en-US', {
  timeZone: 'America/New_York',
  hour: 'numeric',
  minute: '2-digit',
  second: '2-digit',
  hour12: true,
})

function updateClock() {
  try {
    const now = trueNow()
    const emoji = clockEmoji(now, 'America/New_York')
    const timeString = easternClockFormat.format(now)
    const dateDifference = dayDifference(now, 'America/New_York')
    const dateDifferenceString =
      dateDifference > 0
        ? ' (tomorrow)'
        : dateDifference < 0
          ? ' (yesterday)'
          : ''

    clockTimeElement.textContent = `${emoji} ${timeString} Eastern${dateDifferenceString}`
  } catch (e) {
    console.error('Error updating clock:', e)
    if (window.stopStatusUpdate) return
    clockTimeElement.textContent = 'Error displaying time'
  }

  clockElement.classList.remove('loading')
}

async function updateSlack() {
  try {
    const { presence } = await (await fetch('/api/slack')).json()
    if (window.stopStatusUpdate) return
    slackStatusElement.textContent =
      presence === 'active' ? '🟢 Active on Slack' : '⚪️ Away from Slack'
    slackElement.classList.remove('loading', 'error')
  } catch (e) {
    console.error('Error updating Slack status:', e)
    if (window.stopStatusUpdate) return
    slackElement.classList.remove('loading')
    slackElement.classList.add('error')
    slackStatusElement.textContent = '⚪️ Error loading Slack status'
  }
}

const musicHost = 'live.jeremywoolley.com'
let musicState = null
let musicLastContact = Date.now()
let musicSuffix = null

function receiveMusic(message) {
  if (window.stopStatusUpdate) return
  musicLastContact = Date.now()
  if (message.server_time) syncClock(message.server_time)
  if (message.type === 'ping') return
  musicState = message
  renderMusic()
}

function renderMusic() {
  const track = musicState?.track
  if (!track?.title) {
    musicStatusElement.textContent = ''
    musicSuffix = null
    return
  }

  const artists = (track.artists ?? [])
    .map((artist) => artist.name)
    .filter(Boolean)
    .join(', ')
  const href = track.links?.spotify ?? track.links?.youtube
  const link = document.createElement(href ? 'a' : 'span')
  if (href) link.href = href
  link.textContent = artists ? `${track.title} by ${artists}` : track.title

  const prefix = {
    playing: 'Now playing: ',
    paused: 'Paused: ',
    stopped: '',
  }[musicState.state]
  musicSuffix = document.createTextNode('')
  musicStatusElement.textContent = prefix
  musicStatusElement.append(link, musicSuffix)
  updateMusic()
}

function updateMusic() {
  const now = Date.now()
  const sinceContact = now - musicLastContact
  if (!musicState && sinceContact <= 10_000) return
  const hidden = !musicSuffix || sinceContact > 120_000

  musicElement.classList.remove('loading')
  musicElement.style.display = hidden ? 'none' : ''
  if (hidden) return

  const { state, track, position_ms, as_of, started_at, ended_at } = musicState
  if (state === 'stopped') {
    const durationString = formatAgo(ended_at ?? started_at, trueNow())
    musicSuffix.data = ` (${durationString} ago)`
    return
  }

  const elapsed = state === 'playing' ? trueNow() - as_of : 0
  const position = Math.min(
    Math.max(position_ms + elapsed, 0),
    track.duration_ms ?? Infinity
  )
  musicSuffix.data = track.duration_ms
    ? ` (${formatTime(position)} / ${formatTime(track.duration_ms)})`
    : ''
}

async function connectMusic() {
  try {
    receiveMusic(await (await fetch(`https://${musicHost}/now`)).json())
  } catch (e) {
    console.error('Error loading music status:', e)
  }

  let delay = 1000
  const open = () => {
    if (window.stopStatusUpdate) return
    const socket = new WebSocket(`wss://${musicHost}/ws`)
    socket.addEventListener('open', () => {
      delay = 1000
    })
    socket.addEventListener('message', (event) => {
      if (window.stopStatusUpdate) return socket.close()
      receiveMusic(JSON.parse(event.data))
    })
    socket.addEventListener('close', () => {
      setTimeout(open, delay)
      delay = Math.min(delay * 2, 30_000)
    })
  }
  open()
}

async function updateGitHub() {
  try {
    const events = await (
      await fetch('https://api.github.com/users/jeremy46231/events')
    ).json()
    if (window.stopStatusUpdate) return

    const latestPush = Array.isArray(events)
      ? events.find(
          (event) =>
            event.type === 'PushEvent' && event.actor.login === 'jeremy46231'
        )
      : null
    if (!latestPush) throw new Error('No recent push events found')

    const repo = latestPush.repo.name
    const sha = latestPush.payload.head
    let message = latestPush.payload.commits?.at(-1)?.message
    if (!message) {
      const cache = JSON.parse(localStorage.getItem('github_commit_cache'))
      if (cache?.sha === sha) {
        message = cache.message
      } else {
        const commit = await (
          await fetch(`https://api.github.com/repos/${repo}/commits/${sha}`)
        ).json()
        if (window.stopStatusUpdate) return
        message = firstLine(commit.commit.message)
        localStorage.setItem(
          'github_commit_cache',
          JSON.stringify({ sha, message })
        )
      }
    }

    const link = document.createElement('a')
    link.href = `https://github.com/${repo}/commit/${sha}`
    const code = document.createElement('code')
    code.textContent = sha.substring(0, 7)
    link.append(code)
    const ago = formatAgo(Date.parse(latestPush.created_at), trueNow())
    githubStatusElement.replaceChildren(
      link,
      `: "${firstLine(message)}" (${ago} ago)`
    )
    githubElement.classList.remove('loading', 'error')
  } catch (e) {
    console.error('Error updating GitHub status:', e)
    if (window.stopStatusUpdate) return
    githubElement.classList.remove('loading')
    githubElement.classList.add('error')
    githubStatusElement.textContent = 'Error loading GitHub status'
  }
}

connectMusic()
;(async () => {
  while (true) {
    if (window.stopStatusUpdate) break
    updateClock()
    updateMusic()
    const msLeftInSecond = 1000 - (trueNow() % 1000)
    await sleep(msLeftInSecond)
  }
})()
;(async () => {
  while (true) {
    while (document.visibilityState !== 'visible') await sleep(500)
    if (window.stopStatusUpdate) break
    await updateSlack()
    await sleep(30_000)
  }
})()
;(async () => {
  while (true) {
    while (document.visibilityState !== 'visible') await sleep(500)
    if (window.stopStatusUpdate) break
    await updateGitHub()
    await sleep(90_000)
  }
})()

function firstLine(text) {
  const line = text.split('\n')[0]
  return line.length > 100 ? `${line.slice(0, 100)}…` : line
}

function formatTime(ms) {
  const seconds = Math.floor(ms / 1000)
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms))
}
