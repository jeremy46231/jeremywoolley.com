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

function updateDates() {
  const now = trueNow()
  const age = String(
    ageOn(now, { year: 2008, month: 11, day: 14 }, 'America/Los_Angeles')
  )
  const year = String(new Date(now).getFullYear())
  if (ageElement.textContent !== age) ageElement.textContent = age
  if (yearElement.textContent !== year) yearElement.textContent = year
}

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

const live = { music: null, github: null, slack: null }
const loadingUntil = Date.now() + 10000
let musicSuffix = null
let githubSuffix = null

function receive(message) {
  if (window.stopStatusUpdate) return
  if (message.server_time) syncClock(message.server_time)
  if (!(message.topic in live)) return
  live[message.topic] = message.data
  if (message.topic === 'music') renderMusic()
  if (message.topic === 'github') renderGitHub()
  if (message.topic === 'slack') updateSlack()
}

function connect() {
  let delay = 1000
  const open = () => {
    if (window.stopStatusUpdate) return
    const socket = new WebSocket(
      `wss://live.jeremywoolley.com/ws?topics=${Object.keys(live).join(',')}`
    )
    socket.addEventListener('open', () => {
      delay = 1000
    })
    socket.addEventListener('message', (event) => {
      if (window.stopStatusUpdate) return socket.close()
      receive(JSON.parse(event.data))
    })
    socket.addEventListener('close', () => {
      setTimeout(open, delay)
      delay = Math.min(delay * 2, 30000)
    })
  }
  open()
}

function settle(element, shown) {
  element.classList.remove('loading')
  element.style.display = shown ? '' : 'none'
}

function updateSlack() {
  const slack = live.slack
  if (!slack && Date.now() < loadingUntil) return
  settle(slackElement, slack)
  if (!slack) return
  slackStatusElement.textContent =
    slack.presence === 'active' ? '🟢 Active on Slack' : '⚪️ Away from Slack'
}

function renderMusic() {
  const music = live.music
  const track = music && music.track
  if (!track || !track.title) {
    musicStatusElement.textContent = ''
    musicSuffix = null
    return
  }

  const artists = (track.artists || [])
    .map((artist) => artist.name)
    .filter(Boolean)
    .join(', ')
  const links = track.links || {}
  const href = links.spotify != null ? links.spotify : links.youtube
  const link = document.createElement(href ? 'a' : 'span')
  if (href) link.href = href
  link.textContent = artists ? `${track.title} by ${artists}` : track.title

  const prefix = {
    playing: 'Now playing: ',
    paused: 'Paused: ',
    stopped: '',
  }[music.state]
  musicSuffix = document.createTextNode('')
  musicStatusElement.textContent = prefix
  musicStatusElement.append(link, musicSuffix)
  updateMusic()
}

function updateMusic() {
  if (!live.music && Date.now() < loadingUntil) return
  settle(musicElement, musicSuffix)
  if (!musicSuffix) return

  const { state, track, position_ms, as_of, started_at, ended_at } = live.music
  if (state === 'stopped') {
    const durationString = formatAgo(
      ended_at != null ? ended_at : started_at,
      trueNow()
    )
    musicSuffix.data = ` (${durationString} ago)`
    return
  }

  const elapsed = state === 'playing' ? trueNow() - as_of : 0
  const position = Math.min(
    Math.max(position_ms + elapsed, 0),
    track.duration_ms != null ? track.duration_ms : Infinity
  )
  musicSuffix.data = track.duration_ms
    ? ` (${formatTime(position)} / ${formatTime(track.duration_ms)})`
    : ''
}

function renderGitHub() {
  const push = live.github
  if (!push) {
    githubSuffix = null
    return
  }
  const link = document.createElement('a')
  link.href = `https://github.com/${push.repo}/commit/${push.sha}`
  const code = document.createElement('code')
  code.textContent = push.sha.substring(0, 7)
  link.append(code)
  const message =
    push.message.length > 100 ? `${push.message.slice(0, 100)}…` : push.message
  githubSuffix = document.createTextNode('')
  githubStatusElement.textContent = ''
  githubStatusElement.append(link, `: "${message}"`, githubSuffix)
  updateGitHub()
}

function updateGitHub() {
  if (!live.github && Date.now() < loadingUntil) return
  settle(githubElement, githubSuffix)
  if (!githubSuffix) return
  githubSuffix.data = ` (${formatAgo(live.github.pushed_at, trueNow())} ago)`
}

connect()
;(async () => {
  while (true) {
    if (window.stopStatusUpdate) break
    updateDates()
    updateClock()
    updateSlack()
    updateMusic()
    updateGitHub()
    const msLeftInSecond = 1000 - (trueNow() % 1000)
    await sleep(msLeftInSecond)
  }
})()

function formatTime(ms) {
  const seconds = Math.floor(ms / 1000)
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms))
}
