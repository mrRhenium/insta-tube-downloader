# InstaTube Downloader

Mobile-first Next.js app to download **YouTube / YouTube Music** videos and audio, and **Instagram Reels/posts**, by pasting a link.

- Home → choose **YouTube** or **Instagram** → paste link → pick a quality → download.
- UI: [Ant Design](https://ant.design) (dark theme) + Tailwind utilities for layout.
- Extraction: pure JavaScript (`youtubei.js` for YouTube, Instagram embed page parsing). **No yt-dlp / ffmpeg**, so it runs on Vercel.

## Run locally

```bash
npm install
npm run dev        # http://localhost:3000  (open it from your phone via your LAN IP)
```

## Deploy to Vercel

Push the repo and import it in Vercel. No environment variables are needed.
`/api/download` sets `maxDuration = 300` (needs Vercel Fluid compute, which is the default on new projects).

## Project structure

```
src/
├── app/                    # Routes (App Router)
│   ├── layout.tsx, page.tsx, globals.css
│   ├── youtube/, instagram/        # Downloader pages
│   └── api/info, api/download      # Route handlers
├── components/
│   ├── layout/             # SiteHeader, ThemeToggle
│   ├── home/               # Home page content
│   ├── downloader/         # DownloaderPage, OptionRow
│   ├── common/             # PlatformIcon
│   └── providers/          # Ant Design + theme provider
├── constants/              # limits.ts (250 MB), platforms.ts
├── lib/
│   ├── server/             # youtube, instagram, stream, cache, rate-limit, errors
│   └── utils/              # format, validators (shared client/server)
└── types/                  # Shared TypeScript types
public/assets/              # Logo / favicon source images
```

## RapidAPI setup (recommended)

YouTube and Instagram often block requests that come from cloud servers such as Vercel. The app therefore uses the
[Auto Download All In One](https://rapidapi.com/coder2077/api/instagram-tiktok-youtube-downloader) API on RapidAPI when a key is configured.

1. Subscribe to the API's free **Basic** plan on RapidAPI.
2. Copy `.env.example` to `.env.local` and set `RAPIDAPI_KEY`. On Vercel, add the same variable under
   *Settings -> Environment Variables* and **redeploy**.

How it is used (free plan: 1,000 credits / month, hard limit):

| Action | Call | Credits |
|---|---|---|
| Paste a YouTube link | `GET /youtube/info` (quality list + sizes) | 2 |
| Tap Download on YouTube | `POST /youtube/download` (one quality, or MP3) | 15 |
| Instagram, only if Instagram refuses our server | `GET /fetch` | ~2 |

Optional backup key: set `RAPIDAPI_KEY_2` (a second account subscribed to the same API). Keys are tried in order
(`RAPIDAPI_KEY`, then `RAPIDAPI_KEY_2`); a key that fails or is out of credits is skipped for a few minutes. If both fail,
YouTube falls back to direct extraction. Note: RapidAPI/providers may not allow several free accounts to get around plan limits.

So the free plan covers roughly 55-60 YouTube downloads a month. Instagram is read directly first (free); the API is only a backup.
If the API is unreachable, out of credits or the key is wrong, YouTube falls back to direct extraction automatically.
Only small JSON replies go through RapidAPI (anything over 1 MB is refused); files are fetched from the links in those replies, so
RapidAPI's bandwidth allowance is not used.

## Install as an app (PWA)

The site is an installable PWA: `src/app/manifest.ts` (name, icons, shortcuts), `public/sw.js` (offline screen + static-file cache; never touches `/api/*`), `src/app/offline/page.tsx`, and an **Install** button in the header (`src/components/pwa/InstallButton.tsx`). The service worker is registered in production builds only. On Android/desktop Chrome the button opens the install dialog; on iPhone it shows the "Add to Home Screen" steps. Installing needs HTTPS (Vercel provides it). To refresh cached files after a change, bump `VERSION` in `public/sw.js`.

## How downloads work

- `GET /api/info?platform=…&url=…` returns title, thumbnail and every available option.
- `GET /api/download?...&check=1` validates a download and returns either the size, or (for API downloads) a ready file link that the browser opens directly.
- Without the API, files are streamed through the server in ranged chunks (nothing is stored). Files **over 250 MB** are refused (`src/constants/limits.ts`).

## Known limitations (by design of the no-ffmpeg approach)

- Without the API, YouTube only serves **360p with sound** as a single file. Higher qualities are video-only (clearly labelled) and YouTube often refuses them to servers, so many videos show only 360p.
- **Audio** is either a direct M4A/WebM stream, or (when YouTube blocks those) the audio track **extracted from the 360p file** and saved as M4A. Extraction copies the AAC audio without re-encoding (via `mediabunny`); nothing is converted to MP3.
- Instagram: public posts only, single original quality. "Audio only" is extracted from the reel's video file.
- YouTube/Instagram may block datacenter IPs (including Vercel's) at times, which shows a friendly error.
- Please respect creators and each platform's terms. Download only what you have rights to.
