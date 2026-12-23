ALTER TABLE project_review_settings
  ALTER COLUMN push_min_changed_files SET DEFAULT 0,
  ALTER COLUMN push_min_diff_bytes SET DEFAULT 0,
  ALTER COLUMN push_min_commit_count SET DEFAULT 0,
  ALTER COLUMN push_debounce_seconds SET DEFAULT 0;

-- Preserve the effective V79 values where a project relied on NULL fallbacks.
UPDATE project_review_settings
SET push_min_changed_files = COALESCE(push_min_changed_files, 10),
    push_min_diff_bytes = COALESCE(push_min_diff_bytes, 30000),
    push_min_commit_count = COALESCE(push_min_commit_count, 3),
    push_debounce_seconds = COALESCE(push_debounce_seconds, 300)
WHERE push_min_changed_files IS NULL
   OR push_min_diff_bytes IS NULL
   OR push_min_commit_count IS NULL
   OR push_debounce_seconds IS NULL;

UPDATE project_review_settings
SET push_min_changed_files = 0,
    push_min_diff_bytes = 0,
    push_min_commit_count = 0,
    push_debounce_seconds = 0
WHERE trigger_on_push = FALSE
  AND push_min_changed_files = 10
  AND push_min_diff_bytes = 30000
  AND push_min_commit_count = 3
  AND push_debounce_seconds = 300
  AND COALESCE(push_max_changed_files, -1) = -1
  AND COALESCE(push_max_diff_bytes, -1) = -1;
