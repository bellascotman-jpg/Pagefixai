# SCF — AI Commerce Feed & Profit-First Catalog Firewall

## Scope and isolation

SCF is an additive module. Its data lives in the Scf-prefixed Prisma models and PostgreSQL tables. It uses the existing authenticated Shopify connection only as a read-only source. It does not modify storefront products, product publication state, inventory, existing integration credentials, audit records, billing, authentication, or existing webhooks.

The Shopify dashboard connection must be active and have product and inventory read access. SCF separately snapshots product variants, availability, and unit costs. The optional 30-day sales-velocity import requires read_orders access and reads order line items from the last 60 days (30-day sales count plus last-sale recency); it does not modify orders or customer records. Return-rate and shipping inputs remain merchant-provided because refunds are not treated as confirmed product returns. The current order metrics import processes up to 1,000 recent orders and rejects an order with more than 25 line items rather than silently undercounting it. The initial connector is Shopify-only; WooCommerce is not enabled by this module yet. The current synchronous catalog import is bounded to 1,000 products per run; larger catalogs need a bulk-operation/background import extension.

## Module operations

1. Open Dashboard → AI Commerce Feed & Firewall.
2. Sync the connected Shopify catalog.
3. Configure the merchant's store country, target markets, core sizes, and thresholds.
4. Import 30-day sales velocity with read_orders access, then enter missing COGS, shipping and return-rate data.
5. Review the firewall decisions.
6. Generate a feed token and copy the hosted feed URLs.

Products with missing financial inputs are NEEDS_REVIEW. The paid-ads feed includes only ELIGIBLE products. SUPPRESSED and NEEDS_REVIEW products are not included in the paid-ads feed. None of these decisions changes the storefront listing.

## Feeds

- ai-catalog.jsonl: OpenAI-compatible line-delimited product discovery feed.
- ai-catalog.json: JSON array representation of the discovery catalog.
- ai-catalog.xml: XML representation of the discovery catalog.
- paid-ads.json: variant-level products that pass the profit and inventory firewall.
- paid-ads.xml: Google Shopping-compatible RSS/XML feed with custom_label_0 through custom_label_4 for Merchant Center scheduled fetch.
- llms.txt: catalog index; copy its content to the merchant's own storefront root if they want a first-party /llms.txt.

Feed routes require the generated feed token. Store only the token hash in the database. Rotate the token to revoke previously shared URLs.

## AI discovery caveats

A hosted feed is not an automatic listing or ranking guarantee. ChatGPT merchant feed submission requires merchant identity verification and platform onboarding/eligibility. OpenAI’s current standard file-upload documentation is US-focused; non-US merchants must confirm market/currency eligibility with OpenAI before relying on the generated JSONL feed. Google Search merchant-listing eligibility requires valid product pages and structured data; Merchant Center is a separate merchant workflow. Claude and other assistants rely on their own web search, crawl and fetch policies. llms.txt is supplementary guidance, not a universal indexing API.

The dashboard provides a Shopify Liquid Product/Offer JSON-LD snippet and crawler allow guidance. Claude search and user-fetch crawlers are separate from its training crawler; merchants should make an explicit choice about training access rather than accidentally changing it. The merchant must install and validate the snippet in the storefront theme, ensure robots/CDN rules allow public product pages, and submit feeds through platform-specific merchant tools where available.

## AI enrichment

Enrichment uses the server-side OpenAI Responses API only when OPENAI_API_KEY is configured. No API key means no enrichment jobs are queued. The worker records each request in an append-only token ledger. Limits:
- SCF_OPENAI_MODEL (default gpt-4.1-mini)
- SCF_DAILY_TOKEN_LIMIT (default 30000 tokens per user per day)
- SCF_JOBS_PER_RUN (default 2, maximum 2)

Generated attributes pass conservative source-term and risky-claim filters, but this is not a guarantee of semantic truth. Enrichment is excluded from public feeds until a merchant reviews and explicitly approves it in the dashboard. Regenerating enrichment automatically revokes the previous approval.

## Scheduling

/api/scf/jobs/process is a separate CRON_SECRET-protected worker endpoint. It is scheduled daily in vercel.json to remain compatible with lower Vercel plans. The dashboard also provides a manual per-store queue action.

## Database

SCF models are additive and do not declare Prisma relations to existing application models. The repository's current build workflow synchronizes Prisma schema with prisma db push; no production schema synchronization is performed by this feature branch. CI must validate and generate the Prisma client before merge.
