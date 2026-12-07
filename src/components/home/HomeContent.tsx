"use client";

import { ArrowRightOutlined, CheckCircleFilled } from "@ant-design/icons";
import { Card, Tag, Typography } from "antd";
import Link from "next/link";
import PlatformIcon from "@/components/common/PlatformIcon";
import { PLATFORMS } from "@/constants/platforms";
import type { Platform } from "@/types";

const { Title, Paragraph, Text } = Typography;

const STEPS = [
  { title: "Choose a platform", text: "Tap YouTube or Instagram above." },
  {
    title: "Paste the link",
    text: "Copy the video, song or reel link and paste it in.",
  },
  { title: "Pick a quality", text: "Choose video or audio and tap Download." },
];

function PlatformCard({ platform }: { platform: Platform }) {
  const p = PLATFORMS[platform];
  return (
    <Link
      href={`/${platform}`}
      className="block h-full"
      aria-label={`Open ${p.name} downloader`}
    >
      <Card
        hoverable
        styles={{ body: { padding: 0 } }}
        className="h-full overflow-hidden transition-transform active:scale-[0.99]"
      >
        <div
          className="flex items-center gap-4 p-5"
          style={{ background: p.gradient }}
        >
          <span className="grid h-14 w-14 shrink-0 place-items-center rounded-2xl bg-black/25 backdrop-blur">
            <PlatformIcon platform={platform} size={32} />
          </span>
          <div className="min-w-0">
            <div className="text-xl font-bold leading-tight text-white">
              {p.name}
            </div>
            <div className="text-sm text-white/85">{p.title}</div>
          </div>
          <ArrowRightOutlined className="ml-auto text-xl text-white" />
        </div>
        <div className="p-5">
          <Paragraph type="secondary" className="!mb-3">
            {p.description}
          </Paragraph>
          <div className="flex flex-wrap gap-2">
            {p.chips.map((c) => (
              <Tag key={c} variant="filled" className="!m-0">
                {c}
              </Tag>
            ))}
          </div>
        </div>
      </Card>
    </Link>
  );
}

export default function HomeContent() {
  return (
    <div className="pt-4 sm:pt-8">
      <div className="mb-6 text-center">
        <Title level={1} className="!mb-2 !text-[1.7rem] !leading-tight sm:!text-4xl">
          Download videos{" "}
          <span
            className="bg-clip-text text-transparent"
            style={{ backgroundImage: "linear-gradient(90deg, #ff3d6e, #b44dff)" }}
          >
            &amp; audio
          </span>
        </Title>
        <Paragraph type="secondary" className="!mb-3 text-base">
          Pick where your link comes from. Fast, free and made for your phone.
        </Paragraph>
        <div className="flex flex-wrap justify-center gap-2">
          {["Free", "No sign-up", "Up to 4K", "MP3 / M4A audio"].map((t) => (
            <Tag key={t} variant="filled" className="!m-0">
              {t}
            </Tag>
          ))}
        </div>
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <PlatformCard platform="youtube" />
        <PlatformCard platform="instagram" />
      </div>

      <div className="mt-6">
        <Card title="How it works">
          <ol className="m-0 list-none space-y-4 p-0">
            {STEPS.map((s, i) => (
              <li key={s.title} className="flex gap-3">
                <span className="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-[#ff3d6e]/20 text-sm font-bold text-[#ff7a9c]">
                  {i + 1}
                </span>
                <div>
                  <Text strong>{s.title}</Text>
                  <div className="text-sm text-muted">{s.text}</div>
                </div>
              </li>
            ))}
          </ol>
          <div className="mt-5 flex items-start gap-2 rounded-xl bg-soft p-3 text-sm text-muted">
            <CheckCircleFilled className="mt-0.5 text-[#52c41a]" />
            <span>
              Files up to 250 MB can be downloaded. For bigger files choose a
              lower quality.
            </span>
          </div>
        </Card>
      </div>
    </div>
  );
}
