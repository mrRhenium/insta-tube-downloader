"use client";

import { DownloadOutlined, WarningOutlined } from "@ant-design/icons";
import { Button, Tag, Typography } from "antd";
import { formatBytes } from "@/lib/utils/format";
import { MAX_DOWNLOAD_BYTES } from "@/constants/limits";
import type { DownloadOption } from "@/types";

export default function OptionRow({
  option,
  busy,
  onDownload,
}: {
  option: DownloadOption;
  busy: boolean;
  onDownload: (option: DownloadOption) => void;
}) {
  const tooLarge = option.size != null && option.size > MAX_DOWNLOAD_BYTES;
  const height = option.kind === "video" ? parseInt(option.label, 10) || 0 : 0;
  const badge = height >= 2160 ? "4K" : height >= 1080 ? "Full HD" : height >= 720 ? "HD" : null;

  return (
    <div className="flex items-center gap-3 rounded-2xl border border-line bg-soft p-3 sm:p-4">
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <Typography.Text strong className="!text-lg">
            {option.label}
          </Typography.Text>
          {badge && (
            <Tag className="!m-0" color="magenta">
              {badge}
            </Tag>
          )}
          <Tag className="!m-0 uppercase" variant="filled">
            {option.ext}
          </Tag>
          <Tag className="!m-0" variant="filled" color={tooLarge ? "warning" : undefined}>
            {option.sizeApprox ? "~" : ""}
            {formatBytes(option.size)}
          </Tag>
        </div>
        {option.note && (
          <div className="mt-1 text-xs text-muted">
            {!option.hasAudio && option.kind === "video" ? "🔇 " : ""}
            {option.note}
          </div>
        )}
      </div>

      <Button
        type={tooLarge ? "default" : "primary"}
        size="large"
        loading={busy}
        icon={tooLarge ? <WarningOutlined /> : <DownloadOutlined />}
        onClick={() => onDownload(option)}
        aria-label={`Download ${option.label} ${option.ext}`}
        className="shrink-0"
      >
        <span className="hidden min-[350px]:inline">{tooLarge ? "Too large" : "Download"}</span>
      </Button>
    </div>
  );
}
