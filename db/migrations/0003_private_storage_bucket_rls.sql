-- 0003_private_storage_bucket_rls.sql
-- Ensure the meal-photos Supabase Storage bucket is private and folder-isolated per user_id.
-- Safely no-ops on plain PostgreSQL databases that do not include the Supabase storage schema.

DO $$
BEGIN
    IF EXISTS (
        SELECT 1
        FROM information_schema.tables
        WHERE table_schema = 'storage' AND table_name = 'buckets'
    ) THEN
        INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
        VALUES (
            'meal-photos',
            'meal-photos',
            false,
            6291456,
            ARRAY['image/jpeg', 'image/png', 'image/webp']
        )
        ON CONFLICT (id) DO UPDATE
            SET public = false,
                file_size_limit = EXCLUDED.file_size_limit,
                allowed_mime_types = EXCLUDED.allowed_mime_types;
    END IF;

    IF EXISTS (
        SELECT 1
        FROM information_schema.tables
        WHERE table_schema = 'storage' AND table_name = 'objects'
    ) THEN
        DROP POLICY IF EXISTS meal_photos_select_own ON storage.objects;
        CREATE POLICY meal_photos_select_own ON storage.objects
            FOR SELECT TO authenticated
            USING (
                bucket_id = 'meal-photos'
                AND (storage.foldername(name))[1] = auth.uid()::text
            );

        DROP POLICY IF EXISTS meal_photos_insert_own ON storage.objects;
        CREATE POLICY meal_photos_insert_own ON storage.objects
            FOR INSERT TO authenticated
            WITH CHECK (
                bucket_id = 'meal-photos'
                AND (storage.foldername(name))[1] = auth.uid()::text
            );

        DROP POLICY IF EXISTS meal_photos_delete_own ON storage.objects;
        CREATE POLICY meal_photos_delete_own ON storage.objects
            FOR DELETE TO authenticated
            USING (
                bucket_id = 'meal-photos'
                AND (storage.foldername(name))[1] = auth.uid()::text
            );
    END IF;
END $$;
