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

// Update my age if needed
const birthday = Temporal.ZonedDateTime.from(
  '2008-11-14T00:00-08[America/Los_Angeles]'
)
const age = Temporal.Now.instant().since(birthday).round({
  largestUnit: 'years',
  relativeTo: birthday,
  roundingMode: 'trunc',
}).years
// const article =
//   age.toFixed()[0] === '8' || age === 11 || age === 18 ? 'an' : 'a'
ageElement.textContent = age

// Update the copyright year if needed
// I don't think this is how the legal system works, but it makes my website look more up-to-date ;)
yearElement.innerText = Temporal.Now.plainDateISO().year

function updateClock() {
  try {
    const now = Temporal.Now.zonedDateTimeISO('America/New_York')
    const localDate = Temporal.Now.plainDateISO()
    const emoji = plainTimeToEmoji(now.toPlainTime())
    const timeString = now.toLocaleString('en-US', {
      hour: 'numeric',
      minute: '2-digit',
      second: '2-digit',
      hour12: true,
    })
    const dateDifference = localDate.until(now.toPlainDate()).days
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
    /**
     * @typedef {Object} SlackStatus
     * @property {string} [status_emoji]
     * @property {string} [status_text]
     * @property {string} [huddle_state]
     * @property {string} [presence]
     * @property {Array<{unicode?: string, display_url?: string}>} [status_emoji_display_info]
     */

    /** @type {SlackStatus} */
    const slackData = await (await fetch('/api/slack')).json()
    if (window.stopStatusUpdate) return

    let statusText = ''
    /** @type {null | string | Element} */
    let statusEmoji = null

    // Commented out to keep status private (only show online/offline)
    // const customEmojiInfo = slackData.status_emoji_display_info?.[0]
    // if (
    //   slackData.status_emoji &&
    //   slackData.status_emoji !== ':tw_musical_note:'
    // ) {
    //   if (customEmojiInfo?.unicode) {
    //     statusEmoji = String.fromCodePoint(
    //       parseInt(customEmojiInfo.unicode, 16)
    //     )
    //   } else if (customEmojiInfo?.display_url) {
    //     const img = document.createElement('img')
    //     img.src = customEmojiInfo.display_url
    //     img.alt = slackData.status_emoji
    //     img.style.display = 'inline'
    //     img.style.height = '1em'
    //     img.style.width = '1em'
    //     img.style.verticalAlign = '-0.1em'
    //     statusEmoji = img
    //   } else {
    //     statusEmoji = slackData.status_emoji
    //   }
    // } else if (slackData.huddle_state === 'in_a_huddle') {
    //   statusEmoji = '🎧'
    // }
    if (slackData.presence === 'active') {
      statusEmoji = '🟢'
    } else {
      statusEmoji = '⚪️'
    }

    // Commented out to keep status private (only show online/offline)
    // if (
    //   slackData.status_text &&
    //   slackData.status_emoji !== ':tw_musical_note:'
    // ) {
    //   statusText = slackData.status_text
    // } else if (slackData.huddle_state === 'in_a_huddle') {
    //   statusText = 'In a huddle'
    // }
    statusText =
      slackData.presence === 'active' ? 'Active on Slack' : 'Away from Slack'

    console.log('Slack status:', statusText)

    slackStatusElement.textContent = ''
    slackStatusElement.append(statusEmoji)
    slackStatusElement.append(` ${statusText}`)
    slackElement.classList.remove('loading')
    slackElement.classList.remove('error')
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
let musicClockOffset = 0
let musicLastContact = Date.now()
let musicSuffix = null

function receiveMusic(message) {
  if (window.stopStatusUpdate) return
  musicLastContact = Date.now()
  if (message.server_time) {
    musicClockOffset = message.server_time - Date.now()
  }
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
  console.log('Music status:', musicState.state, link.textContent)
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

  const { state, track, position_ms, as_of, started_at, ended_at } =
    musicState
  if (state === 'stopped') {
    const date = Temporal.Instant.fromEpochMilliseconds(ended_at ?? started_at)
    const durationString = formatDuration(
      Temporal.Now.instant().since(date),
      date.toZonedDateTimeISO(Temporal.Now.timeZoneId())
    )
    musicSuffix.data = ` (${durationString} ago)`
    return
  }

  const elapsed = state === 'playing' ? now + musicClockOffset - as_of : 0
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
    /**
     * @typedef {Object} GitHubEvent
     * @property {string} type
     * @property {{login: string}} actor
     * @property {{name: string}} repo
     * @property {string} created_at
     * @property {Object} payload
     * @property {string} payload.head
     * @property {string} payload.ref
     * @property {Array<{sha: string, message: string}>} [payload.commits]
     */

    /** @type {GitHubEvent[]} */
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

    if (latestPush) {
      const repo = latestPush.repo.name
      const fullSha = latestPush.payload.head
      const hash = fullSha.substring(0, 7)
      const link = `https://github.com/${repo}/commit/${fullSha}`
      let message

      // Check if we have commit message in the payload
      if (
        latestPush.payload &&
        latestPush.payload.commits &&
        latestPush.payload.commits.length > 0
      ) {
        const lastCommit =
          latestPush.payload.commits[latestPush.payload.commits.length - 1]
        message = lastCommit.message.split('\n')[0].slice(0, 101)
        if (message.length > 100) message = message.slice(0, 100) + '…'
      } else {
        // Try to get from cache first
        const cachedData = localStorage.getItem('github_commit_cache')
        let cache = cachedData ? JSON.parse(cachedData) : null

        if (cache && cache.sha === fullSha) {
          message = cache.message
        } else {
          // Fetch commit details from GitHub API
          // Fetch commit details from GitHub API
          /** @type {{commit: {message: string}}} */
          const commitData = await (
            await fetch(
              `https://api.github.com/repos/${repo}/commits/${fullSha}`
            )
          ).json()
          if (window.stopStatusUpdate) return

          message = commitData.commit.message.split('\n')[0].slice(0, 101)
          if (message.length > 100) message = message.slice(0, 100) + '…'

          // Cache the result
          localStorage.setItem(
            'github_commit_cache',
            JSON.stringify({ sha: fullSha, message })
          )
        }
      }

      const date = Temporal.Instant.from(latestPush.created_at)
      const duration = Temporal.Now.instant().since(date)
      const durationString = formatDuration(
        duration,
        date.toZonedDateTimeISO(Temporal.Now.timeZoneId())
      )

      githubStatusElement.textContent = ''
      const linkElement = document.createElement('a')
      linkElement.href = link

      const commitIDElement = document.createElement('code')
      commitIDElement.textContent = hash
      linkElement.append(commitIDElement)

      githubStatusElement.append(linkElement)
      githubStatusElement.append(`: "${message}" (${durationString} ago)`)

      console.log('GitHub status:', githubStatusElement.innerText)
    } else {
      throw new Error('No recent push events found')
    }

    githubElement.classList.remove('loading')
    githubElement.classList.remove('error')
  } catch (e) {
    console.error('Error updating GitHub status:', e)
    if (window.stopStatusUpdate) return
    githubElement.classList.remove('loading')
    githubElement.classList.add('error')
    // Keep the icon, but update text
    githubStatusElement.textContent = 'Error loading GitHub status'
  }
}

window.stopStatusUpdate = false
connectMusic()
;(async () => {
  while (true) {
    if (window.stopStatusUpdate) break
    updateClock()
    updateMusic()
    const msLeftInSecond =
      1000 - (Temporal.Now.instant().epochMilliseconds % 1000)
    await sleep(msLeftInSecond) // Update every second (aligned with clock)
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

// Helper functions

function formatTime(ms) {
  const seconds = Math.floor(ms / 1000)
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

/**
 * @param {Temporal.Duration} duration
 * @param {Temporal.ZonedDateTime} relativeTo
 */
function formatDuration(duration, relativeTo) {
  const roundSettings =
    Temporal.Duration.compare(duration, { days: 3 }, { relativeTo }) === 1
      ? { smallestUnit: 'days' }
      : Temporal.Duration.compare(duration, { minutes: 5 }, { relativeTo }) ===
          1
        ? { largestUnit: 'hours', smallestUnit: 'minutes' }
        : { largestUnit: 'minutes', smallestUnit: 'seconds' }
  const rounded = duration.round(roundSettings, { relativeTo })
  const string = rounded.toLocaleString('en', { style: 'long' })
  return string
}

/**
 * @param {Temporal.PlainTime} time
 */
function plainTimeToEmoji(time) {
  const rounded = time.round({ smallestUnit: 'minutes', roundingIncrement: 30 })
  const hour = rounded.hour % 12
  const is30Minutes = rounded.minute === 30

  const hourEmojis = '🕛,🕐,🕑,🕒,🕓,🕔,🕕,🕖,🕗,🕘,🕙,🕚'.split(',')
  const halfHourEmojis = '🕧,🕜,🕝,🕞,🕟,🕠,🕡,🕢,🕣,🕤,🕥,🕦'.split(',')

  const hourEmoji = is30Minutes ? halfHourEmojis[hour] : hourEmojis[hour]

  return hourEmoji
}
