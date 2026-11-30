DROP POLICY IF EXISTS "Signals readable for 5 minutes" ON public.game_signals;
CREATE POLICY "Signals readable for 5 minutes" ON public.game_signals FOR SELECT
USING (
  created_at > (now() - interval '5 minutes')
  AND game_code NOT LIKE 'CHAT\_ROOM:%'
  AND game_code NOT LIKE 'MSG\_PAYLOAD:%'
  AND game_code NOT LIKE 'SYSTEM:%'
  AND game_code NOT LIKE 'SPAM\_TRACKER:%'
);
DROP POLICY IF EXISTS "Signed-in users can post a signal" ON public.game_signals;
CREATE POLICY "Signed-in users can post a signal" ON public.game_signals FOR INSERT TO authenticated
WITH CHECK (
  length(trim(game_code)) BETWEEN 1 AND 32
  AND length(trim(sender_name)) BETWEEN 1 AND 64
  AND length(trim(message)) BETWEEN 1 AND 500
  AND (slot_number IS NULL OR slot_number BETWEEN 0 AND 16)
  AND game_code NOT LIKE 'CHAT\_ROOM:%'
  AND game_code NOT LIKE 'MSG\_PAYLOAD:%'
  AND game_code NOT LIKE 'SYSTEM:%'
  AND game_code NOT LIKE 'SPAM\_TRACKER:%'
);