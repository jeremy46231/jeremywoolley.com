# [jeremywoolley.com](https://jeremywoolley.com)

This is my personal site. It's static, served by a Cloudflare Worker, and the live status comes from [live.jeremywoolley.com](https://live.jeremywoolley.com).

There is no build step and no minification. Static files in `src/` are served as-is so View Source shows exactly what I wrote.

## Development

Run `pnpm install`, then `pnpm dev` to start the local Worker dev server.

## Deploy

Run:

`pnpm run deploy`
