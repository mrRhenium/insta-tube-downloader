export type Platform = "youtube" | "instagram";
export type OptionKind = "video" | "audio" | "image";

export interface DownloadOption {
  /** Opaque id understood by /api/download (itag for YouTube, key for Instagram). */
  id: string;
  kind: OptionKind;
  /** Big label, e.g. "1080p" or "128 kbps". */
  label: string;
  /** File extension without dot, e.g. "mp4". */
  ext: string;
  /** Size in bytes, or null if unknown. */
  size: number | null;
  /** True when `size` is an estimate (bitrate x duration). */
  sizeApprox?: boolean;
  /** Whether a video file has an audio track (always true for audio). */
  hasAudio: boolean;
  /** Extra short note shown under the label. */
  note?: string;
}

export interface MediaInfo {
  platform: Platform;
  id: string;
  title: string;
  author: string;
  /** Seconds, or null. */
  duration: number | null;
  thumbnail: string | null;
  options: DownloadOption[];
  /** Tab that should be open first. */
  defaultKind: OptionKind;
  /** Set when the link came from YouTube Music. */
  isMusic?: boolean;
}
