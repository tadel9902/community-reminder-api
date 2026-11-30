-- 1. Restrict profile reads to the owner only (email was publicly readable)
DROP POLICY IF EXISTS "Profiles are viewable by everyone" ON public.profiles;
CREATE POLICY "Users can view their own profile"
ON public.profiles FOR SELECT TO authenticated
USING (auth.uid() = id);

REVOKE SELECT ON public.profiles FROM anon;

-- 2. Only signed-in users can post game signals
DROP POLICY IF EXISTS "Anyone can post a signal" ON public.game_signals;
CREATE POLICY "Signed-in users can post a signal"
ON public.game_signals FOR INSERT TO authenticated
WITH CHECK (
  length(trim(game_code)) BETWEEN 1 AND 32
  AND length(trim(sender_name)) BETWEEN 1 AND 64
  AND length(trim(message)) BETWEEN 1 AND 500
  AND (slot_number IS NULL OR (slot_number >= 0 AND slot_number <= 16))
);

GRANT INSERT ON public.game_signals TO authenticated;
REVOKE INSERT ON public.game_signals FROM anon;

-- 3. Do not let API roles call SECURITY DEFINER functions directly
REVOKE EXECUTE ON FUNCTION public.handle_new_user() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.set_updated_at() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.has_role(uuid, public.app_role) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.rls_auto_enable() FROM PUBLIC, anon, authenticated;