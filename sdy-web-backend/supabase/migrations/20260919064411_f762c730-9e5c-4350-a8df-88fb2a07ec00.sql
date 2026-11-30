-- about_profile: remove public read (data served via server function with service role)
DROP POLICY "Public read about_profile" ON public.about_profile;

-- support_conversations: owner + admin only
DROP POLICY "Public access conversations" ON public.support_conversations;
CREATE POLICY "Users manage own conversations"
ON public.support_conversations FOR ALL TO authenticated
USING (user_id = auth.uid())
WITH CHECK (user_id = auth.uid());
CREATE POLICY "Admins manage all conversations"
ON public.support_conversations FOR ALL TO authenticated
USING (public.has_role(auth.uid(), 'admin'))
WITH CHECK (public.has_role(auth.uid(), 'admin'));

-- support_messages: via conversation ownership + admin
DROP POLICY "Public access messages" ON public.support_messages;
CREATE POLICY "Users manage messages in own conversations"
ON public.support_messages FOR ALL TO authenticated
USING (EXISTS (
  SELECT 1 FROM public.support_conversations c
  WHERE c.id = support_messages.conversation_id AND c.user_id = auth.uid()
))
WITH CHECK (EXISTS (
  SELECT 1 FROM public.support_conversations c
  WHERE c.id = support_messages.conversation_id AND c.user_id = auth.uid()
));
CREATE POLICY "Admins manage all messages"
ON public.support_messages FOR ALL TO authenticated
USING (public.has_role(auth.uid(), 'admin'))
WITH CHECK (public.has_role(auth.uid(), 'admin'));

-- clan_quest_state: only verified clan owners + admins
DROP POLICY "Authenticated users can read quest state" ON public.clan_quest_state;
CREATE POLICY "Clan owners read quest state"
ON public.clan_quest_state FOR SELECT TO authenticated
USING (
  public.has_role(auth.uid(), 'admin')
  OR EXISTS (
    SELECT 1 FROM public.clan_verifications cv
    WHERE cv.clan_id = clan_quest_state.clan_id
      AND cv.user_id = auth.uid()
      AND cv.verified = true
  )
);

-- autoskip_tick_logs: admin read only (UI reads via server function)
DROP POLICY "Authenticated users read tick logs" ON public.autoskip_tick_logs;
CREATE POLICY "Admins read tick logs"
ON public.autoskip_tick_logs FOR SELECT TO authenticated
USING (public.has_role(auth.uid(), 'admin'));

-- players / player_names: drop public direct read (search goes through server functions)
DROP POLICY "Players are publicly readable" ON public.players;
DROP POLICY "Name history is publicly readable" ON public.player_names;