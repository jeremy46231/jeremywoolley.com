const slackCacheKey = new Request('https://jeremywoolley.com/api/slack')
const slackRefreshMs = 60_000

function jsonResponse(body) {
  return new Response(body, {
    headers: {
      'Content-Type': 'application/json',
      'Cache-Control': 'no-store',
    },
  })
}

async function handleSlack(env, ctx) {
  if (!env.SLACK_TOKEN) {
    return new Response('Missing SLACK_TOKEN', { status: 500 })
  }

  const cache = caches.default
  const cached = await cache.match(slackCacheKey)
  const fetchedAt = Number(cached?.headers.get('X-Fetched-At') ?? 0)
  if (cached && Date.now() - fetchedAt < slackRefreshMs) {
    return jsonResponse(cached.body)
  }

  const presence = await (
    await fetch('https://slack.com/api/users.getPresence?user=U06UYA5GMB5', {
      headers: { Authorization: `Bearer ${env.SLACK_TOKEN}` },
    })
  ).json()

  if (!presence.ok) {
    if (cached) return jsonResponse(cached.body)
    return new Response('Error fetching data', { status: 500 })
  }

  const body = JSON.stringify({ presence: presence.presence })
  ctx.waitUntil(
    cache.put(
      slackCacheKey,
      new Response(body, {
        headers: {
          'Cache-Control': 'max-age=86400',
          'X-Fetched-At': String(Date.now()),
        },
      })
    )
  )
  return jsonResponse(body)
}

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url)

    if (url.pathname === '/api/slack') {
      return handleSlack(env, ctx)
    }

    return env.ASSETS.fetch(request)
  },
}
