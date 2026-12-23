-- Read model for /feed.json. feed_items holds each finished drop so a read no
-- longer re-renders unchanged posts. Triggers own invalidation: any write that
-- can alter a rendered drop bumps gen and clears rev, whichever code path (or
-- manual SQL) made it. Sort keys stay on clusters, so score decay never
-- touches this table. See worker/src/normalize/feedItems.ts.

-- Newest post from an enabled source; NULL hides the cluster from the feed.
ALTER TABLE clusters ADD COLUMN feed_last_seen INTEGER;

CREATE TABLE IF NOT EXISTS feed_items (
  cluster_id TEXT PRIMARY KEY,
  -- Normalized cluster domain, for domain_meta invalidation.
  domain TEXT,
  -- Bumped by every invalidation; a render only commits against the gen it read.
  gen INTEGER NOT NULL DEFAULT 0,
  -- Worker revision that rendered the row; NULL means it must be re-rendered.
  rev TEXT,
  -- Rendered FeedItem JSON; NULL with rev set means the public policy hides it.
  item TEXT,
  -- Known-domain and logo/Radar lookups the render depended on.
  ctx TEXT,
  -- Expiry of the domain_meta row used, if any.
  stale_at INTEGER
) WITHOUT ROWID;

UPDATE clusters SET feed_last_seen = (
  SELECT p.posted_at FROM posts p LEFT JOIN sources s ON s.id = p.source_id
  WHERE p.cluster_id = clusters.id AND COALESCE(s.enabled, 1) = 1
  ORDER BY p.posted_at DESC LIMIT 1
);
INSERT OR IGNORE INTO feed_items (cluster_id, domain) SELECT id, lower(trim(domain)) FROM clusters;

CREATE INDEX IF NOT EXISTS feed_items_domain ON feed_items(domain) WHERE domain IS NOT NULL;

-- Partial indexes replace the full ones: feed reads seek straight to a page and
-- non-drops stop paying index writes on every decay.
DROP INDEX IF EXISTS clusters_feed_score;
DROP INDEX IF EXISTS clusters_feed_new;
CREATE INDEX IF NOT EXISTS clusters_public_score
  ON clusters(score DESC, feed_last_seen DESC, id ASC)
  WHERE feed_last_seen IS NOT NULL AND COALESCE(is_drop, 1) = 1;
CREATE INDEX IF NOT EXISTS clusters_public_new
  ON clusters(feed_last_seen DESC, score DESC, id ASC)
  WHERE feed_last_seen IS NOT NULL AND COALESCE(is_drop, 1) = 1;

CREATE TRIGGER IF NOT EXISTS feed_items_cluster_insert AFTER INSERT ON clusters
BEGIN
  INSERT INTO feed_items (cluster_id, domain) VALUES (NEW.id, lower(trim(NEW.domain)))
    ON CONFLICT(cluster_id) DO UPDATE SET domain = excluded.domain, gen = gen + 1, rev = NULL, item = NULL;
  UPDATE clusters SET feed_last_seen = (
    SELECT p.posted_at FROM posts p LEFT JOIN sources s ON s.id = p.source_id
    WHERE p.cluster_id = NEW.id AND COALESCE(s.enabled, 1) = 1
    ORDER BY p.posted_at DESC LIMIT 1
  ) WHERE id = NEW.id AND EXISTS (SELECT 1 FROM posts WHERE cluster_id = NEW.id);
END;

CREATE TRIGGER IF NOT EXISTS feed_items_cluster_update
AFTER UPDATE OF project, ticker, domain, chains, task_types, summary, summary_source, risk_level, risk_reasons,
  surf_tier, surf_rank, is_drop, reward_pool, deadline, deadline_updated_at, cost, steps ON clusters
WHEN OLD.project IS NOT NEW.project OR OLD.ticker IS NOT NEW.ticker OR OLD.domain IS NOT NEW.domain
  OR OLD.chains IS NOT NEW.chains OR OLD.task_types IS NOT NEW.task_types
  OR OLD.summary IS NOT NEW.summary OR OLD.summary_source IS NOT NEW.summary_source
  OR OLD.risk_level IS NOT NEW.risk_level OR OLD.risk_reasons IS NOT NEW.risk_reasons
  OR OLD.surf_tier IS NOT NEW.surf_tier OR OLD.surf_rank IS NOT NEW.surf_rank OR OLD.is_drop IS NOT NEW.is_drop
  OR OLD.reward_pool IS NOT NEW.reward_pool OR OLD.deadline IS NOT NEW.deadline
  OR OLD.deadline_updated_at IS NOT NEW.deadline_updated_at
  OR OLD.cost IS NOT NEW.cost OR OLD.steps IS NOT NEW.steps
BEGIN
  UPDATE feed_items SET domain = lower(trim(NEW.domain)), gen = gen + 1, rev = NULL, item = NULL
  WHERE cluster_id = NEW.id;
END;

CREATE TRIGGER IF NOT EXISTS feed_items_cluster_delete AFTER DELETE ON clusters
BEGIN
  DELETE FROM feed_items WHERE cluster_id = OLD.id;
END;

CREATE TRIGGER IF NOT EXISTS feed_items_post_insert AFTER INSERT ON posts WHEN NEW.cluster_id IS NOT NULL
BEGIN
  UPDATE feed_items SET gen = gen + 1, rev = NULL, item = NULL WHERE cluster_id = NEW.cluster_id;
  UPDATE clusters SET feed_last_seen = NEW.posted_at
  WHERE id = NEW.cluster_id AND (feed_last_seen IS NULL OR feed_last_seen < NEW.posted_at)
    AND COALESCE((SELECT enabled FROM sources WHERE id = NEW.source_id), 1) = 1;
END;

CREATE TRIGGER IF NOT EXISTS feed_items_post_update
AFTER UPDATE OF cluster_id, source_id, post_url, posted_at, text, urls, is_roundup ON posts
WHEN OLD.cluster_id IS NOT NEW.cluster_id OR OLD.source_id IS NOT NEW.source_id OR OLD.post_url IS NOT NEW.post_url
  OR OLD.posted_at IS NOT NEW.posted_at OR OLD.text IS NOT NEW.text OR OLD.urls IS NOT NEW.urls
  OR OLD.is_roundup IS NOT NEW.is_roundup
BEGIN
  UPDATE feed_items SET gen = gen + 1, rev = NULL, item = NULL WHERE cluster_id IN (OLD.cluster_id, NEW.cluster_id);
  UPDATE clusters SET feed_last_seen = (
    SELECT p.posted_at FROM posts p LEFT JOIN sources s ON s.id = p.source_id
    WHERE p.cluster_id = clusters.id AND COALESCE(s.enabled, 1) = 1
    ORDER BY p.posted_at DESC LIMIT 1
  ) WHERE id IN (OLD.cluster_id, NEW.cluster_id);
END;

CREATE TRIGGER IF NOT EXISTS feed_items_post_delete AFTER DELETE ON posts WHEN OLD.cluster_id IS NOT NULL
BEGIN
  UPDATE feed_items SET gen = gen + 1, rev = NULL, item = NULL WHERE cluster_id = OLD.cluster_id;
  UPDATE clusters SET feed_last_seen = (
    SELECT p.posted_at FROM posts p LEFT JOIN sources s ON s.id = p.source_id
    WHERE p.cluster_id = OLD.cluster_id AND COALESCE(s.enabled, 1) = 1
    ORDER BY p.posted_at DESC LIMIT 1
  ) WHERE id = OLD.cluster_id AND feed_last_seen <= OLD.posted_at;
END;

CREATE TRIGGER IF NOT EXISTS feed_items_source_insert AFTER INSERT ON sources
BEGIN
  UPDATE feed_items SET gen = gen + 1, rev = NULL, item = NULL
  WHERE cluster_id IN (SELECT cluster_id FROM posts WHERE source_id = NEW.id);
  UPDATE clusters SET feed_last_seen = (
    SELECT p.posted_at FROM posts p LEFT JOIN sources s ON s.id = p.source_id
    WHERE p.cluster_id = clusters.id AND COALESCE(s.enabled, 1) = 1
    ORDER BY p.posted_at DESC LIMIT 1
  ) WHERE id IN (SELECT cluster_id FROM posts WHERE source_id = NEW.id);
END;

CREATE TRIGGER IF NOT EXISTS feed_items_source_update AFTER UPDATE OF enabled, platform, handle ON sources
WHEN OLD.enabled IS NOT NEW.enabled OR OLD.platform IS NOT NEW.platform OR OLD.handle IS NOT NEW.handle
BEGIN
  UPDATE feed_items SET gen = gen + 1, rev = NULL, item = NULL
  WHERE cluster_id IN (SELECT cluster_id FROM posts WHERE source_id = NEW.id);
  UPDATE clusters SET feed_last_seen = (
    SELECT p.posted_at FROM posts p LEFT JOIN sources s ON s.id = p.source_id
    WHERE p.cluster_id = clusters.id AND COALESCE(s.enabled, 1) = 1
    ORDER BY p.posted_at DESC LIMIT 1
  ) WHERE id IN (SELECT cluster_id FROM posts WHERE source_id = NEW.id);
END;

CREATE TRIGGER IF NOT EXISTS feed_items_source_delete AFTER DELETE ON sources
BEGIN
  UPDATE feed_items SET gen = gen + 1, rev = NULL, item = NULL
  WHERE cluster_id IN (SELECT cluster_id FROM posts WHERE source_id = OLD.id);
  UPDATE clusters SET feed_last_seen = (
    SELECT p.posted_at FROM posts p LEFT JOIN sources s ON s.id = p.source_id
    WHERE p.cluster_id = clusters.id AND COALESCE(s.enabled, 1) = 1
    ORDER BY p.posted_at DESC LIMIT 1
  ) WHERE id IN (SELECT cluster_id FROM posts WHERE source_id = OLD.id);
END;

CREATE TRIGGER IF NOT EXISTS feed_items_domain_meta_insert AFTER INSERT ON domain_meta
BEGIN
  UPDATE feed_items SET gen = gen + 1, rev = NULL, item = NULL WHERE domain = NEW.domain;
END;

CREATE TRIGGER IF NOT EXISTS feed_items_domain_meta_update
AFTER UPDATE OF logo_url, og_image, og_title, og_description, tvl_usd, expires_at ON domain_meta
WHEN OLD.logo_url IS NOT NEW.logo_url OR OLD.og_image IS NOT NEW.og_image OR OLD.og_title IS NOT NEW.og_title
  OR OLD.og_description IS NOT NEW.og_description OR OLD.tvl_usd IS NOT NEW.tvl_usd
  OR OLD.expires_at IS NOT NEW.expires_at
BEGIN
  UPDATE feed_items SET gen = gen + 1, rev = NULL, item = NULL WHERE domain = NEW.domain;
END;

CREATE TRIGGER IF NOT EXISTS feed_items_domain_meta_delete AFTER DELETE ON domain_meta
BEGIN
  UPDATE feed_items SET gen = gen + 1, rev = NULL, item = NULL WHERE domain = OLD.domain;
END;
