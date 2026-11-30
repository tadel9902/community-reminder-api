CREATE TABLE public.hesai_bot_users (
  player_id TEXT PRIMARY KEY,
  status BOOLEAN DEFAULT true NOT NULL,
  expires_at TIMESTAMP WITH TIME ZONE NOT NULL,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW() NOT NULL,
  updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW() NOT NULL
);

ALTER TABLE public.hesai_bot_users ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Admin full access hesai_bot_users" 
ON public.hesai_bot_users 
FOR ALL 
TO authenticated 
USING (auth.uid() IN (SELECT user_id FROM user_roles WHERE role = 'admin'));

-- Optional: Create trigger for updated_at if the function handle_updated_at() exists
DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_proc WHERE proname = 'handle_updated_at') THEN
        CREATE TRIGGER handle_updated_at_hesai_bot_users
          BEFORE UPDATE ON public.hesai_bot_users
          FOR EACH ROW
          EXECUTE FUNCTION public.handle_updated_at();
    END IF;
END $$;
