import { TargetBoard } from "@/features/targets/target-board";
import { byChannel, loadTargets } from "@/features/targets/target-rows";
import type { Channel } from "@/lib/targets";

/** 批次视图的公共外壳：四个批次页只是把 channel 换掉 */
export async function TargetChannelView({ channel }: { channel: Channel }) {
  const rows = byChannel(await loadTargets(), channel);
  return <TargetBoard targets={rows} channel={channel} />;
}
