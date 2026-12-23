ALTER TABLE article_jobs ADD COLUMN IF NOT EXISTS generated_article_id BIGINT REFERENCES articles(id) ON DELETE SET NULL;

