import { useClanMembers } from "@/hooks/useClanMembers";
import { VipPlayersView, type VipPlayersViewProps } from "./VipPlayersView";
export function VipPlayersCard({
  clanId,
  ...props
}: Omit<VipPlayersViewProps, "members"> & { clanId: string }) {
  const members = useClanMembers(clanId);
  return <VipPlayersView {...props} members={members} />;
}
