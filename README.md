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

## How downloads work

- `GET /api/info?platform=…&url=…` returns title, thumbnail and every available option.
- `GET /api/download?platform=…&id=…&opt=…` streams the file through the server in 8 MB ranged chunks (nothing is stored). `&check=1` only validates and returns the size, so the UI can show errors as toasts before the browser download starts.
- Files **over 250 MB** are refused (`src/constants/limits.ts`); the UI shows a toast asking for a lower quality.

## Known limitations (by design of the no-ffmpeg approach)

- YouTube only serves **360p with sound** as a single file. Higher qualities are video-only (clearly labelled) and YouTube often refuses them to servers, so many videos show only 360p.
- **Audio** is either a direct M4A/WebM stream, or (when YouTube blocks those) the audio track **extracted from the 360p file** and saved as M4A. Extraction copies the AAC audio without re-encoding (via `mediabunny`); nothing is converted to MP3.
- Instagram: public posts only, single original quality. "Audio only" is extracted from the reel's video file.
- YouTube/Instagram may block datacenter IPs (including Vercel's) at times, which shows a friendly error.
- Please respect creators and each platform's terms. Download only what you have rights to.
