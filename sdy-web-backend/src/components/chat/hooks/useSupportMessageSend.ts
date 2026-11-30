import { publicErrorMessage } from "@/lib/errors";
import { useEffect, useRef, useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { toast } from "sonner";
import { sendSupportMessage, type ChatConversation, type ChatMessage } from "@/lib/chat";
import { getDeviceFingerprint } from "@/lib/security";
import { chatSound } from "../utils/chatSound";
import { useSupportImageDraft } from "./useSupportImageDraft";

interface Props {
  conversation: ChatConversation | null;
  senderName: string;
  guestId: string | null;
  identityKey: string;
  blocked: boolean;
  cooldownSeconds: number;
  onSent: (message: ChatMessage, conversationId: string) => void;
}

export function useSupportMessageSend(props: Props) {
  const [inputMsg, setInputMsg] = useState("");
  const [replyDraft, setReplyDraft] = useState<{
    message: ChatMessage;
    identityKey: string;
  } | null>(null);
  const replyTo =
    replyDraft?.message.conversation_id === props.conversation?.id &&
    replyDraft?.identityKey === props.identityKey
      ? replyDraft.message
      : null;
  const draft = useSupportImageDraft(props.conversation?.id, props.identityKey);
  const activeId = useRef(props.conversation?.id);
  activeId.current = props.conversation?.id;
  const activeIdentity = useRef(props.identityKey);
  activeIdentity.current = props.identityKey;
  const inFlight = useRef(false);
  useEffect(() => {
    setInputMsg("");
    setReplyDraft(null);
  }, [props.conversation?.id, props.identityKey]);
  const mutation = useMutation({
    mutationFn: async (snapshot: {
      conversationId: string;
      text: string;
      image: typeof draft.image;
      replyToId: string | null;
      identityKey: string;
      senderName: string;
      guestId: string | null;
    }) => {
      return sendSupportMessage({
        data: {
          conversationId: snapshot.conversationId,
          senderName: snapshot.senderName,
          content: snapshot.text,
          guestId: snapshot.guestId,
          deviceFingerprint: getDeviceFingerprint(),
          ...(snapshot.image
            ? snapshot.image.kind === "sticker"
              ? { stickerId: snapshot.image.stickerId }
              : { image: { base64: snapshot.image.base64 } }
            : {}),
          ...(snapshot.replyToId ? { replyToId: snapshot.replyToId } : {}),
        },
      });
    },
    onSuccess: ({ message }, snapshot) => {
      if (activeIdentity.current !== snapshot.identityKey) return;
      if (activeId.current === snapshot.conversationId) {
        setInputMsg((current) => (current.trim() === snapshot.text ? "" : current));
        draft.clearImage();
        setReplyDraft((current) => (current?.message.id === snapshot.replyToId ? null : current));
      }
      chatSound.playOutgoing();
      props.onSent(message, snapshot.conversationId);
    },
    onError: (err) => toast.error(publicErrorMessage(err, "Không gửi được tin nhắn.")),
    onSettled: () => {
      inFlight.current = false;
    },
  });
  const handleSendMessage = () => {
    if (props.blocked) {
      toast.error("Bạn đã bị hạn chế gửi tin nhắn.");
      return;
    }
    if (props.cooldownSeconds > 0 || inFlight.current || draft.compressing) return;
    const text = inputMsg.trim();
    if ((!text && !draft.image) || !props.conversation) return;
    inFlight.current = true;
    mutation.mutate({
      conversationId: props.conversation.id,
      text,
      image: draft.image,
      replyToId: replyTo?.id ?? null,
      identityKey: props.identityKey,
      senderName: props.senderName,
      guestId: props.guestId,
    });
  };
  return {
    inputMsg,
    setInputMsg,
    handleSendMessage,
    sending: mutation.isPending,
    ...draft,
    replyTo,
    startReply: (message: ChatMessage) => {
      if (
        message.conversation_id === props.conversation?.id &&
        message.msg_type === "text" &&
        !props.blocked
      )
        setReplyDraft({ message, identityKey: props.identityKey });
    },
    cancelReply: () => setReplyDraft(null),
  };
}
