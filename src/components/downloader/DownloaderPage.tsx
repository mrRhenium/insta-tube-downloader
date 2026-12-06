"use client";

import {
  ArrowLeftOutlined,
  AudioOutlined,
  CopyOutlined,
  LinkOutlined,
  PictureOutlined,
  SearchOutlined,
  VideoCameraOutlined,
} from "@ant-design/icons";
import { Alert, App, Button, Card, Empty, Input, Segmented, Skeleton, Tag, Typography } from "antd";
import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import OptionRow from "@/components/downloader/OptionRow";
import PlatformIcon from "@/components/common/PlatformIcon";
import { formatBytes, formatDuration } from "@/lib/utils/format";
import { MAX_DOWNLOAD_BYTES } from "@/constants/limits";
import { PLATFORMS } from "@/constants/platforms";
import type { DownloadOption, MediaInfo, OptionKind, Platform } from "@/types";
import { isHostOf, parseInstagram, parseYouTube } from "@/lib/utils/validators";

const { Title, Text, Paragraph } = Typography;

const KIND_META: Record<OptionKind, { label: string; icon: React.ReactNode }> = {
  video: { label: "Video", icon: <VideoCameraOutlined /> },
  audio: { label: "Audio", icon: <AudioOutlined /> },
  image: { label: "Image", icon: <PictureOutlined /> },
};

type Status = "idle" | "loading" | "done" | "error";

export default function DownloaderPage({ platform }: { platform: Platform }) {
  const cfg = PLATFORMS[platform];
  const other: Platform = platform === "youtube" ? "instagram" : "youtube";
  const { message } = App.useApp();

  const [url, setUrl] = useState("");
  const [status, setStatus] = useState<Status>("idle");
  const [error, setError] = useState<string | null>(null);
  const [wrongPlatform, setWrongPlatform] = useState(false);
  const [info, setInfo] = useState<MediaInfo | null>(null);
  const [kind, setKind] = useState<OptionKind>("video");
  const [busyId, setBusyId] = useState<string | null>(null);

  const abortRef = useRef<AbortController | null>(null);
  const resultRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => () => abortRef.current?.abort(), []);

  const parse = platform === "youtube" ? parseYouTube : parseInstagram;

  async function fetchInfo(link = url) {
    const value = link.trim();
    setError(null);
    setWrongPlatform(false);

    if (!value) {
      setError("Paste a link first.");
      return;
    }
    if (!parse(value)) {
      if (isHostOf(value, other) || (platform === "youtube" ? parseInstagram(value) : parseYouTube(value))) {
        setWrongPlatform(true);
        setError(`That looks like a${other === "instagram" ? "n" : ""} ${PLATFORMS[other].name} link.`);
      } else {
        setError(
          platform === "youtube"
            ? "That isn't a valid YouTube video link. Use a link like youtube.com/watch?v=… or youtu.be/…"
            : "That isn't a valid Instagram link. Use a link like instagram.com/reel/…",
        );
      }
      return;
    }

    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    setStatus("loading");
    setInfo(null);

    try {
      const qs = new URLSearchParams({ platform, url: value });
      const res = await fetch(`/api/info?${qs}`, { signal: controller.signal });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || "Couldn't fetch this link.");
      const media = data as MediaInfo;
      setInfo(media);
      setKind(media.defaultKind);
      setStatus("done");
      requestAnimationFrame(() => resultRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }));
    } catch (err) {
      if ((err as Error).name === "AbortError") return;
      setStatus("error");
      setError(
        err instanceof TypeError ? "Network problem. Check your connection and try again." : (err as Error).message,
      );
    }
  }

  async function pasteFromClipboard() {
    try {
      const text = (await navigator.clipboard.readText()).trim();
      if (!text) {
        message.info("Your clipboard is empty.");
        return;
      }
      setUrl(text);
      void fetchInfo(text);
    } catch {
      message.warning("Couldn't read the clipboard. Long-press the box and paste the link instead.");
    }
  }

  function clearAll() {
    abortRef.current?.abort();
    setUrl("");
    setInfo(null);
    setError(null);
    setWrongPlatform(false);
    setStatus("idle");
  }

  async function handleDownload(option: DownloadOption) {
    if (!info) return;
    if (option.size != null && option.size > MAX_DOWNLOAD_BYTES) {
      message.warning({
        content: `This file is about ${formatBytes(option.size)}, which is over the ${formatBytes(
          MAX_DOWNLOAD_BYTES,
        )} limit, so we can't download it from here. Please choose a lower quality.`,
        duration: 6,
      });
      return;
    }

    setBusyId(option.id);
    const qs = new URLSearchParams({ platform, id: info.id, opt: option.id });
    if (option.src) {
      // Hand back the link we already found so the server doesn't have to ask the platform again.
      qs.set("src", option.src);
      qs.set("ext", option.ext);
      qs.set("title", info.title);
      qs.set("label", option.label);
      if (option.transform) qs.set("tf", "audio");
    }
    try {
      const res = await fetch(`/api/download?${qs}&check=1`);
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        const text = data.error || "Download failed. Please try again.";
        if (data.code === "too_large") message.warning({ content: text, duration: 6 });
        else message.error(text);
        return;
      }
      const a = document.createElement("a");
      // Some downloads come with a ready-made link; others stream through our own endpoint.
      a.href = typeof data.downloadUrl === "string" ? data.downloadUrl : `/api/download?${qs}`;
      a.download = "";
      a.rel = "noopener";
      document.body.appendChild(a);
      a.click();
      a.remove();
      message.success("Download started. Check your browser's downloads.");
    } catch {
      message.error("Network problem. Check your connection and try again.");
    } finally {
      setBusyId(null);
    }
  }

  const options = useMemo(() => info?.options ?? [], [info]);
  const kinds = useMemo(
    () => (["video", "audio", "image"] as OptionKind[]).filter((k) => options.some((o) => o.kind === k)),
    [options],
  );
  const current = options.filter((o) => o.kind === kind);
  const withSound = current.filter((o) => o.kind !== "video" || o.hasAudio);
  const videoOnly = current.filter((o) => o.kind === "video" && !o.hasAudio);

  const renderRows = (list: DownloadOption[]) => (
    <div className="flex flex-col gap-2.5">
      {list.map((o) => (
        <OptionRow key={o.id} option={o} busy={busyId === o.id} onDownload={handleDownload} />
      ))}
    </div>
  );

  return (
    <div className="flex flex-col gap-5">
      <div className="flex items-center gap-3">
        <Link href="/" aria-label="Back to home">
          <Button shape="circle" icon={<ArrowLeftOutlined />} />
        </Link>
        <span
          className="grid h-10 w-10 shrink-0 place-items-center rounded-xl"
          style={{ background: cfg.gradient }}
          aria-hidden
        >
          <PlatformIcon platform={platform} size={22} />
        </span>
        <div className="min-w-0">
          <Title level={4} className="!m-0 !leading-tight">
            {cfg.name} downloader
          </Title>
          <Text type="secondary" className="text-xs">
            {cfg.title}
          </Text>
        </div>
      </div>

      <Card>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void fetchInfo();
          }}
          className="flex flex-col gap-3"
        >
          <Input
            size="large"
            value={url}
            onChange={(e) => {
              if (e.target.value === "") {
                clearAll();
                return;
              }
              setUrl(e.target.value);
              if (error) setError(null);
            }}
            placeholder={cfg.placeholder}
            prefix={<LinkOutlined className="text-muted" />}
            allowClear
            status={error ? "error" : undefined}
            inputMode="url"
            autoCapitalize="off"
            autoCorrect="off"
            spellCheck={false}
            enterKeyHint="go"
            aria-label="Paste link"
          />

          {error && (
            <Alert
              type="error"
              showIcon
              title={error}
              action={
                wrongPlatform ? (
                  <Link href={`/${other}`}>
                    <Button size="small" type="primary">
                      Open {PLATFORMS[other].name}
                    </Button>
                  </Link>
                ) : undefined
              }
            />
          )}

          <div className="grid grid-cols-[auto_1fr] gap-2.5">
            <Button size="large" icon={<CopyOutlined />} onClick={pasteFromClipboard} disabled={status === "loading"}>
              Paste
            </Button>
            <Button
              size="large"
              type="primary"
              htmlType="submit"
              icon={<SearchOutlined />}
              loading={status === "loading"}
            >
              Get download links
            </Button>
          </div>
        </form>
        <Paragraph type="secondary" className="!mb-0 !mt-3 text-xs">
          Works with: {cfg.accepts}
        </Paragraph>
      </Card>

      <div ref={resultRef} className="scroll-mt-20">
        {status === "loading" && (
          <Card>
            <Skeleton active avatar={{ shape: "square", size: 72 }} title paragraph={{ rows: 2 }} />
            <Skeleton.Button active block size="large" className="!mt-4" />
          </Card>
        )}

        {status === "done" && info && (
          <div className="flex flex-col gap-4">
            <Card styles={{ body: { padding: 12 } }}>
              <div className="flex gap-3">
                <div className="relative h-[84px] w-[132px] shrink-0 overflow-hidden rounded-xl bg-soft sm:h-[96px] sm:w-[160px]">
                  {info.thumbnail && (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={info.thumbnail}
                      alt=""
                      referrerPolicy="no-referrer"
                      className="h-full w-full object-cover"
                    />
                  )}
                  {info.duration ? (
                    <span className="absolute bottom-1 right-1 rounded bg-black/75 px-1.5 py-0.5 text-[11px] font-medium text-white">
                      {formatDuration(info.duration)}
                    </span>
                  ) : null}
                </div>
                <div className="flex min-w-0 flex-col justify-center gap-1">
                  <Text strong className="line-clamp-2 !text-base leading-snug">
                    {info.title}
                  </Text>
                  {info.author && (
                    <Text type="secondary" ellipsis>
                      {info.author}
                    </Text>
                  )}
                  <div>
                    {info.isMusic && <Tag color="magenta">YouTube Music</Tag>}
                    <Tag variant="filled">{options.length} options</Tag>
                  </div>
                </div>
              </div>
            </Card>

            {kinds.length > 1 && (
              <Segmented<OptionKind>
                block
                size="large"
                value={kind}
                onChange={setKind}
                options={kinds.map((k) => ({
                  value: k,
                  icon: KIND_META[k].icon,
                  label: `${KIND_META[k].label} (${options.filter((o) => o.kind === k).length})`,
                }))}
              />
            )}

            {current.length === 0 ? (
              <Empty description="Nothing available here" />
            ) : (
              <>
                {kind === "video" && withSound.length > 0 && videoOnly.length > 0 && (
                  <Alert
                    type="info"
                    showIcon
                    title="About sound"
                    description="Only the lower quality includes sound. HD qualities (720p and up) are video-only. For music or voice, use the Audio tab."
                  />
                )}

                {withSound.length > 0 && (
                  <section className="flex flex-col gap-2.5">
                    {videoOnly.length > 0 && (
                      <Text type="secondary" className="text-xs font-semibold uppercase tracking-wider">
                        Video with sound
                      </Text>
                    )}
                    {renderRows(withSound)}
                  </section>
                )}

                {videoOnly.length > 0 && (
                  <section className="flex flex-col gap-2.5">
                    <Text type="secondary" className="text-xs font-semibold uppercase tracking-wider">
                      HD video only (no sound)
                    </Text>
                    {renderRows(videoOnly)}
                  </section>
                )}

              </>
            )}

            <Text type="secondary" className="text-center text-xs">
              Files over {formatBytes(MAX_DOWNLOAD_BYTES)} can&apos;t be downloaded. Pick a lower quality instead.
            </Text>
          </div>
        )}
      </div>
    </div>
  );
}
