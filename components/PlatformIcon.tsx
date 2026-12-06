import { InstagramFilled, YoutubeFilled } from "@ant-design/icons";
import type { Platform } from "@/lib/types";

export default function PlatformIcon({ platform, size = 28 }: { platform: Platform; size?: number }) {
  const style = { fontSize: size, color: "#fff" };
  return platform === "youtube" ? <YoutubeFilled style={style} /> : <InstagramFilled style={style} />;
}
