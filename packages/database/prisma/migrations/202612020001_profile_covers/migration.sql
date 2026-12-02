-- Small cover images share the bounded inline storage model of profile photos.
-- An additive column preserves the existing image field, schema and history.
BEGIN;

ALTER TABLE public.user_profiles
  ADD COLUMN cover_key TEXT,
  ADD CONSTRAINT user_profiles_cover_key_size
    CHECK (cover_key IS NULL OR octet_length(cover_key) <= 65560);

DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'livestar_app') THEN
    GRANT UPDATE (cover_key) ON public.user_profiles TO livestar_app;
  END IF;
END $$;

-- The existing deletion RPC changes account state before pseudonymizing its
-- profile. Clear new image data without rewriting that applied RPC/migration.
-- Also prevent a later direct profile update from restoring a deleted cover.
CREATE FUNCTION public.clear_deleted_profile_cover() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, public AS $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM public.users
    WHERE id = NEW.user_id
      AND (status IN ('DELETION_PENDING', 'DELETED') OR deleted_at IS NOT NULL)
  ) THEN
    NEW.cover_key := NULL;
  END IF;
  RETURN NEW;
END $$;

REVOKE EXECUTE ON FUNCTION public.clear_deleted_profile_cover() FROM PUBLIC;
CREATE TRIGGER user_profiles_clear_deleted_cover
  BEFORE INSERT OR UPDATE ON public.user_profiles
  FOR EACH ROW EXECUTE FUNCTION public.clear_deleted_profile_cover();

COMMIT;
