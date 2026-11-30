CREATE POLICY "No direct client access to players"
ON public.players FOR SELECT TO authenticated, anon
USING (false);

CREATE POLICY "No direct client access to player_names"
ON public.player_names FOR SELECT TO authenticated, anon
USING (false);