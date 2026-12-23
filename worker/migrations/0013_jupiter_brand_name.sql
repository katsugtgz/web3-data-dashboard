-- DefiLlama lists the product "Jupiter Lend" at the brand's root domain, which
-- named every jup.ag card after it. New rows get "Jupiter" from the domain seed.
UPDATE known_domains SET project = 'Jupiter' WHERE domain = 'jup.ag' AND project = 'Jupiter Lend';
UPDATE clusters SET project = 'Jupiter', project_key = 'jupiter' WHERE domain = 'jup.ag' AND project = 'Jupiter Lend';
