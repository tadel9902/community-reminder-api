import { useState, useEffect } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useAuth } from "./useAuth";
import { saveClanBotSettings } from "@/lib/autoskip";
import {
  DEFAULT_DEBT_CONFIG,
  DEFAULT_VOTE_CONFIG,
  DEFAULT_PRICE_CONFIG,
  DEFAULT_TOP_XP_REWARD,
} from "@/lib/autoskip";
import type {
  ClanBotSettings,
  VipPlayerItem,
  ClanNotificationConfig,
  ClanCommandConfig,
  VoteConfig,
} from "@/lib/autoskip";

export function useClanSettings(clanId: string | null, initialSettings: ClanBotSettings | null) {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const userId = user?.id;

  const [autoSkip, setAutoSkip] = useState(false);
  const [autoFlair, setAutoFlair] = useState(false);
  const [allowDebt, setAllowDebt] = useState(false);
  const [debtConfig, setDebtConfig] = useState(DEFAULT_DEBT_CONFIG);
  const [vipPlayers, setVipPlayers] = useState<VipPlayerItem[]>([]);
  const [isVipEnabled, setIsVipEnabled] = useState(false);
  const [voteConfig, setVoteConfig] = useState<VoteConfig>(DEFAULT_VOTE_CONFIG);
  const [voteQuest, setVoteQuest] = useState(false);
  const [openAllQuest, setOpenAllQuest] = useState(false);
  const [shuffleAfterOpen, setShuffleAfterOpen] = useState(false);
  const [priceConfig, setPriceConfig] = useState(DEFAULT_PRICE_CONFIG);
  const [topXpReward, setTopXpReward] = useState(DEFAULT_TOP_XP_REWARD);
  const [notificationConfig, setNotificationConfig] = useState<ClanNotificationConfig>({});
  const [commandConfig, setCommandConfig] = useState<ClanCommandConfig>({});

  // Đồng bộ khi initialSettings thay đổi
  useEffect(() => {
    {
      const currentSettings = initialSettings?.clanId === clanId ? initialSettings : null;
      if (!currentSettings) {
        setAutoSkip(false);
        setAutoFlair(false);
        setAllowDebt(false);
        setDebtConfig(DEFAULT_DEBT_CONFIG);
        setVipPlayers([]);
        setIsVipEnabled(false);
        setVoteConfig(DEFAULT_VOTE_CONFIG);
        setVoteQuest(false);
        setOpenAllQuest(false);
        setShuffleAfterOpen(false);
        setPriceConfig(DEFAULT_PRICE_CONFIG);
        setTopXpReward(DEFAULT_TOP_XP_REWARD);
        setNotificationConfig({});
        setCommandConfig({});
        return;
      }
      setAutoSkip(currentSettings.autoSkip || false);
      setAutoFlair(currentSettings.autoFlair || false);
      setAllowDebt(currentSettings.allowDebt || false);
      setDebtConfig(currentSettings.debtConfig || DEFAULT_DEBT_CONFIG);
      setVipPlayers(currentSettings.vipConfig?.players || []);
      setIsVipEnabled(currentSettings.vipConfig?.enabled || false);
      setVoteConfig(currentSettings.voteConfig || DEFAULT_VOTE_CONFIG);
      setVoteQuest(currentSettings.voteQuest || false);
      setOpenAllQuest(currentSettings.openAllQuest || false);
      setShuffleAfterOpen(currentSettings.shuffleAfterOpen || false);
      setPriceConfig(
        currentSettings.priceConfig
          ? {
              ...DEFAULT_PRICE_CONFIG,
              ...currentSettings.priceConfig,
              xpSettings: {
                ...DEFAULT_PRICE_CONFIG.xpSettings,
                ...(currentSettings.priceConfig.xpSettings || {}),
              },
            }
          : DEFAULT_PRICE_CONFIG,
      );
      setTopXpReward(currentSettings.topXpReward || DEFAULT_TOP_XP_REWARD);
      setNotificationConfig(currentSettings.notificationConfig || {});
      setCommandConfig(currentSettings.commandConfig || {});
    }
  }, [initialSettings, clanId]);

  const saveMutation = useMutation({
    mutationFn: async () => {
      if (!userId || !clanId) throw new Error("Chưa chọn clan hoặc chưa đăng nhập");
      const settingsPayload = {
        autoSkip,
        autoFlair,
        allowDebt,
        debtConfig,
        vipConfig: { enabled: isVipEnabled, players: vipPlayers },
        voteConfig,
        voteQuest,
        openAllQuest,
        shuffleAfterOpen,
        priceConfig,
        topXpReward,
        notificationConfig,
        commandConfig,
      };
      const result = await saveClanBotSettings({
        data: {
          userId,
          clanId,
          settings: settingsPayload as Record<string, unknown>,
        },
      });
      if (!result.success) throw new Error(result.message);
      return result;
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["clan-quests", userId, clanId] });
    },
  });

  return {
    autoSkip,
    setAutoSkip,
    autoFlair,
    setAutoFlair,
    allowDebt,
    setAllowDebt,
    debtConfig,
    setDebtConfig,
    vipPlayers,
    setVipPlayers,
    isVipEnabled,
    setIsVipEnabled,
    voteConfig,
    setVoteConfig,
    voteQuest,
    setVoteQuest,
    openAllQuest,
    setOpenAllQuest,
    shuffleAfterOpen,
    setShuffleAfterOpen,
    priceConfig,
    setPriceConfig,
    topXpReward,
    setTopXpReward,
    notificationConfig,
    setNotificationConfig,
    commandConfig,
    setCommandConfig,
    saveSettings: saveMutation.mutateAsync,
    isSaving: saveMutation.isPending,
  };
}
