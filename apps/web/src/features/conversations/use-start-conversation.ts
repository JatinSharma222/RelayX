import { useNavigate } from "react-router";
import { useMutation, useQueryClient } from "@tanstack/react-query";

import { api } from "@/lib/api";
import { conversationsKey } from "@/lib/queries";
import { joinRoom } from "@/realtime/sync";

/** Opens (or creates) the DM with a user, joins its room and navigates there. */
export function useStartConversation(onStarted?: () => void) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (userId: string) => api.createConversation(userId),
    onSuccess: async (conversation) => {
      await queryClient.invalidateQueries({ queryKey: conversationsKey });
      joinRoom({ type: "CONVERSATION", id: conversation.id });
      onStarted?.();
      navigate(`/c/${conversation.id}`);
    },
  });
}
