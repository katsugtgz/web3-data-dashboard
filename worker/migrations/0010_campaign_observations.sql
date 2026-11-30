-- One latest discovery per issuer-reviewed campaign and monitored channel.
-- No scraped bodies, expiring credentials, wallet addresses or referral data.
CREATE TABLE IF NOT EXISTS campaign_observations (
  campaign TEXT NOT NULL, source_id TEXT NOT NULL, post_url TEXT NOT NULL,
  posted_at INTEGER NOT NULL, PRIMARY KEY (campaign, source_id)
);
