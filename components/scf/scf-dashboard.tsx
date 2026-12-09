"use client";
import { useCallback,useEffect,useMemo,useState } from "react";

type Product={id:string;title:string;price:string|null;currency:string|null;inventoryQuantity:number|null;availability:string;costOfGoods:string|null;shippingCost:string|null;returnRatePercent:string|null;unitsSold30d:number|null;daysSinceLastSale:number|null;decision:{status:string;reasons:string[];labels:string[];marginPercent:number|null}};
type Data={aiProviderConfigured:boolean;integration:{id:string;shopDomain:string;storeName:string};config:{storeName:string;storeCountry:string|null;targetCountries:string[];coreSizes:string[];minimumMarginPercent:number;maximumReturnRatePercent:number;coreSizeSuppressionPercent:number;slowMoverUnits30dThreshold:number;defaultShippingCost:number|null;feedEnabled:boolean;hasFeedToken:boolean};metrics:{products:number;eligible:number;suppressed:number;needsReview:number;enriched:number;aiTokensUsedToday:number;jobCounts:{status:string;_count:{_all:number}}[]};products:Product[];logs:{id:string;status:string;productsSeen:number;productsEligible:number;productsSuppressed:number;startedAt:string;errorCode:string|null}[]};
type Props={integrationId:string|null;storeName:string|null};
const listValue=(s:string)=>s.split(",").map(v=>v.trim()).filter(Boolean);
const robotsSnippet = [
"User-agent: OAI-SearchBot",
"Allow: /",
"",
"User-agent: ChatGPT-User",
"Allow: /",
"",
"User-agent: Claude-SearchBot",
"Allow: /",
"",
"User-agent: Claude-User",
"Allow: /",
"",
"User-agent: Googlebot",
"Allow: /"
].join("\n");
const shopifyJsonLdSnippet = [
'{% if request.page_type == "product" and product %}',
'<script type="application/ld+json">',
'{',
'  "@context": "https://schema.org",',
'  "@type": "Product",',
'  "name": {{ product.title | json }},',
'  "description": {{ product.description | strip_html | strip_newlines | json }},',
'  "image": [{% for image in product.images limit: 8 %}{{ image | image_url: width: 1200 | prepend: "https:" | json }}{% unless forloop.last %},{% endunless %}{% endfor %}],',
'  "sku": {{ product.selected_or_first_available_variant.sku | json }},',
'  "brand": { "@type": "Brand", "name": {{ product.vendor | json }} },',
'  "offers": {',
'    "@type": "Offer",',
'    "url": {{ canonical_url | json }},',
'    "priceCurrency": {{ cart.currency.iso_code | json }},',
'    "price": {{ product.selected_or_first_available_variant.price | divided_by: 100.0 | json }},',
'    "availability": "{% if product.selected_or_first_available_variant.available %}https://schema.org/InStock{% else %}https://schema.org/OutOfStock{% endif %}",',
'    "itemCondition": "https://schema.org/NewCondition"',
'  }',
'}',
'</script>',
'{% endif %}'
].join("\n");

export default function ScfDashboard({integrationId,storeName}:Props){
 const [data,setData]=useState<Data|null>(null),[loading,setLoading]=useState(Boolean(integrationId)),[busy,setBusy]=useState(""),[error,setError]=useState(""),[notice,setNotice]=useState(""),[token,setToken]=useState(""),[feedUrls,setFeedUrls]=useState<{label:string;url:string}[]>([]);
 const [merchantName,setMerchantName]=useState(""),[storeCountry,setStoreCountry]=useState(""),[targetCountries,setTargetCountries]=useState(""),[coreSizes,setCoreSizes]=useState(""),[minimumMargin,setMinimumMargin]=useState("20"),[maximumReturns,setMaximumReturns]=useState("20"),[sizeThreshold,setSizeThreshold]=useState("50"),[slowMoverThreshold,setSlowMoverThreshold]=useState("2"),[shipping,setShipping]=useState("");
 const load=useCallback(async()=>{if(!integrationId)return;setLoading(true);try{const r=await fetch("/api/scf/dashboard/"+integrationId,{cache:"no-store"});const j=await r.json();if(!r.ok)throw new Error(j.message||j.error||"Could not load commerce feed workspace.");setData(j);setMerchantName(j.config.storeName||"");setStoreCountry(j.config.storeCountry||"");setTargetCountries(j.config.targetCountries.join(", "));setCoreSizes(j.config.coreSizes.join(", "));setMinimumMargin(String(j.config.minimumMarginPercent));setMaximumReturns(String(j.config.maximumReturnRatePercent));setSizeThreshold(String(j.config.coreSizeSuppressionPercent));setSlowMoverThreshold(String(j.config.slowMoverUnits30dThreshold));setShipping(j.config.defaultShippingCost===null?"":String(j.config.defaultShippingCost));setError("");}catch(e){setError(e instanceof Error?e.message:"Could not load module.");}finally{setLoading(false);}},[integrationId]);
 useEffect(()=>{void load();},[load]);
 const request=async(path:string,body?:unknown)=>{const r=await fetch(path,{method:body?"POST":"GET",headers:body?{"content-type":"application/json"}:undefined,body:body?JSON.stringify(body):undefined});const j=await r.json().catch(()=>({}));if(!r.ok)throw new Error(j.message||j.error||"Request failed.");return j;};
 const action=async(name:string)=>{if(!integrationId)return;setBusy(name);setError("");setNotice("");try{if(name==="sync"){const j=await request("/api/scf/catalog/"+integrationId+"/sync",{});setNotice("Catalog sync completed. "+j.productsSeen+" products read; "+j.productsEligible+" eligible and "+j.productsSuppressed+" suppressed by current rules.");}else if(name==="jobs"){const j=await request("/api/scf/dashboard/"+integrationId,{action:"process-jobs"});setNotice("Enrichment worker processed "+j.processed+" jobs: "+j.completed+" completed, "+j.failed+" failed, "+j.skipped+" unchanged.");}else if(name==="token"){const j=await request("/api/scf/dashboard/"+integrationId,{action:"rotate-feed-token"});setToken(j.token);const base=window.location.origin+"/api/scf/feeds/"+integrationId+"/";setFeedUrls([{label:"ChatGPT format · JSONL (check market eligibility)",url:base+"ai-catalog.jsonl?token="+encodeURIComponent(j.token)},{label:"Discovery catalog · JSON",url:base+"ai-catalog.json?token="+encodeURIComponent(j.token)},{label:"Discovery catalog · XML",url:base+"ai-catalog.xml?token="+encodeURIComponent(j.token)},{label:"Profit firewall · JSON",url:base+"paid-ads.json?token="+encodeURIComponent(j.token)},{label:"Google Merchant Center · XML",url:base+"paid-ads.xml?token="+encodeURIComponent(j.token)},{label:"SCF llms.txt index",url:window.location.origin+"/api/scf/discovery/"+integrationId+"/llms.txt?token="+encodeURIComponent(j.token)}]);setNotice("Feed access token created. Copy and store these URLs securely; the token is shown only once.");}else if(name==="disable"){await request("/api/scf/dashboard/"+integrationId,{action:"disable-feed"});setNotice("Public feed access disabled.");}await load();}catch(e){setError(e instanceof Error?e.message:"Action failed.");}finally{setBusy("");}};
 const saveSettings=async()=>{if(!integrationId)return;setBusy("settings");setError("");try{await request("/api/scf/dashboard/"+integrationId,{action:"save-settings",settings:{storeName:merchantName.trim(),storeCountry:storeCountry.toUpperCase(),targetCountries:listValue(targetCountries).map(v=>v.toUpperCase()),coreSizes:listValue(coreSizes),minimumMarginPercent:Number(minimumMargin),maximumReturnRatePercent:Number(maximumReturns),coreSizeSuppressionPercent:Number(sizeThreshold),slowMoverUnits30dThreshold:Number(slowMoverThreshold),defaultShippingCost:shipping.trim()===""?null:Number(shipping)}});setNotice("Firewall and market settings saved.");await load();}catch(e){setError(e instanceof Error?e.message:"Could not save settings.");}finally{setBusy("");}};
 const saveProduct=async(p:Product,fields:{costOfGoods:string;shippingCost:string;returnRatePercent:string;unitsSold30d:string;daysSinceLastSale:string})=>{if(!integrationId)return;try{const r=await fetch("/api/scf/catalog/"+integrationId+"/products/"+p.id,{method:"PATCH",headers:{"content-type":"application/json"},body:JSON.stringify({costOfGoods:fields.costOfGoods===""?null:Number(fields.costOfGoods),shippingCost:fields.shippingCost===""?null:Number(fields.shippingCost),returnRatePercent:fields.returnRatePercent===""?null:Number(fields.returnRatePercent),unitsSold30d:fields.unitsSold30d===""?null:Number(fields.unitsSold30d),daysSinceLastSale:fields.daysSinceLastSale===""?null:Number(fields.daysSinceLastSale)})});if(!r.ok)throw new Error("Could not save product economics.");setNotice("Product financial inputs saved.");await load();}catch(e){setError(e instanceof Error?e.message:"Could not save product data.");}};
 const counts=useMemo(()=>Object.fromEntries((data?.metrics.jobCounts||[]).map(x=>[x.status,x._count._all])),[data]);
 if(!integrationId)return <main className="dashboard scf-page"><header className="topbar"><div><div className="label">COMMERCE DISCOVERY & PROFIT CONTROL</div><h1>AI Commerce Feed & Firewall</h1></div></header><section className="scf-empty"><h2>Connect a Shopify store to begin</h2><p>This module reads your existing Shopify connection. It does not publish, unpublish or edit products in your storefront.</p><a className="button button-primary" href="/dashboard/intelligence/integrations">Connect Shopify store</a></section></main>;
 if(loading&&!data)return <main className="dashboard scf-page"><p>Loading commerce workspace…</p></main>;
 return <main className="dashboard scf-page">
  <header className="topbar scf-topbar"><div><div className="label">COMMERCE DISCOVERY / PROFIT CONTROL</div><h1>AI Commerce Feed & Firewall</h1><p>{storeName||data?.integration.shopDomain} · Shopify catalog</p></div><div className="scf-actions"><button className="button button-secondary" disabled={Boolean(busy)} onClick={()=>void load()}>Refresh</button><button className="button button-primary" disabled={Boolean(busy)} onClick={()=>void action("sync")}>{busy==="sync"?"Syncing…":"Sync catalog"}</button></div></header>
  <div className="scf-main">
   {error&&<div className="scf-alert error" role="alert">{error}</div>}{notice&&<div className="scf-alert success" role="status">{notice}</div>}
   <section className="scf-metrics">
    <article><span>CATALOG PRODUCTS</span><strong>{data?.metrics.products??0}</strong><small>Imported into isolated SCF storage</small></article>
    <article><span>AD-ELIGIBLE</span><strong>{data?.metrics.eligible??0}</strong><small>Passed all enabled profit checks</small></article>
    <article><span>SUPPRESSED</span><strong>{data?.metrics.suppressed??0}</strong><small>Excluded from paid ads feed only</small></article>
    <article><span>NEEDS REVIEW</span><strong>{data?.metrics.needsReview??0}</strong><small>Missing inputs; not assumed profitable</small></article>
    <article><span>AI ENRICHED</span><strong>{data?.metrics.enriched??0}</strong><small>Validated catalog enrichment records</small></article>
   </section>
   <section className="scf-panel">
    <div className="scf-section-head"><div><span className="scf-kicker">01 / AUTOMATION</span><h2>Catalog sync & AI enrichment</h2><p>Read-only Shopify import. AI enrichment runs separately in small, rate-limited batches.</p></div><button className="button button-secondary" disabled={Boolean(busy)} onClick={()=>void action("jobs")}>{busy==="jobs"?"Processing…":"Process enrichment queue"}</button></div>
    <div className="scf-worker"><div><b>Queue status</b><p>{counts.QUEUED||0} queued · {counts.RUNNING||0} running · {counts.FAILED||0} failed</p></div><div><b>AI provider</b><p>{data?.aiProviderConfigured?"Configured":"OPENAI_API_KEY missing"}</p><small>{data?.metrics.aiTokensUsedToday??0} tokens used today</small></div><div><b>Safety</b><p>Source-grounded fields only. Unsupported claims are left blank.</p></div></div>
    <p className="scf-note">AI enrichment requires a server-side OPENAI_API_KEY. Without it, the catalog and deterministic firewall still work; enrichment jobs will remain visibly failed rather than return fabricated content.</p>
   </section>
   <section className="scf-panel">
    <div className="scf-section-head"><div><span className="scf-kicker">02 / RULE ENGINE</span><h2>Profit & size-curve rules</h2><p>These settings control paid advertising eligibility. They never change storefront publication or inventory.</p></div></div>
    <div className="scf-settings-grid">
     <label>Merchant display name<input value={merchantName} maxLength={70} onChange={e=>setMerchantName(e.target.value)} placeholder="Your real business/store name"/></label>
     <label>Store country (ISO-2)<input value={storeCountry} maxLength={2} onChange={e=>setStoreCountry(e.target.value.toUpperCase())} placeholder="e.g. NG"/></label>
     <label>Target countries (comma separated)<input value={targetCountries} onChange={e=>setTargetCountries(e.target.value)} placeholder="NG, US, GB"/></label>
     <label>Core sizes (comma separated)<input value={coreSizes} onChange={e=>setCoreSizes(e.target.value)} placeholder="S, M, L, XL"/></label>
     <label>Minimum margin (%)<input type="number" min="0" max="95" value={minimumMargin} onChange={e=>setMinimumMargin(e.target.value)}/></label>
     <label>Maximum return rate (%)<input type="number" min="0" max="100" value={maximumReturns} onChange={e=>setMaximumReturns(e.target.value)}/></label>
     <label>Core-size unavailable threshold (%)<input type="number" min="1" max="100" value={sizeThreshold} onChange={e=>setSizeThreshold(e.target.value)}/></label><label>Slow-mover units sold in 30 days or fewer<input type="number" min="0" max="10000" value={slowMoverThreshold} onChange={e=>setSlowMoverThreshold(e.target.value)}/></label>
     <label>Default shipping cost (store currency)<input type="number" min="0" step="0.01" value={shipping} onChange={e=>setShipping(e.target.value)} placeholder="Set only if known"/></label>
    </div>
    <div className="scf-form-foot"><span>Products with missing cost, shipping or return-rate data are marked NEEDS REVIEW, not assumed profitable.</span><button className="button button-primary" disabled={Boolean(busy)} onClick={()=>void saveSettings()}>{busy==="settings"?"Saving…":"Save firewall settings"}</button></div>
   </section>
   <section className="scf-panel">
    <div className="scf-section-head"><div><span className="scf-kicker">03 / PRODUCT ECONOMICS</span><h2>Catalog decisions</h2><p>Enter missing product-level costs and return rates. Shopify variant unit costs are imported where available.</p></div></div>
    <div className="scf-product-list">{(data?.products||[]).map(p=><ProductRow key={p.id} product={p} onSave={saveProduct}/>)}</div>
    {!data?.products.length&&<p className="scf-note">No product snapshots yet. Run a catalog sync after connecting Shopify.</p>}
   </section>
   <section className="scf-panel">
    <div className="scf-section-head"><div><span className="scf-kicker">04 / AI SEARCH DISCOVERY</span><h2>Make your catalog machine-readable</h2><p>Prepare a structured product feed and public discovery resources for AI shopping and search systems.</p></div><span className={"scf-status "+(data?.config.feedEnabled?"on":"off")}>{data?.config.feedEnabled?"Feed enabled":"Feed disabled"}</span></div>
    <div className="scf-platform-grid">
     <article><b>ChatGPT shopping</b><p>OpenAI product feed in JSONL format. A merchant must claim/verify its business and submit the hosted feed through Business Hub. OpenAI’s current standard file-upload path is US-focused; non-US merchants must confirm market eligibility with OpenAI before relying on this feed. Approval and country availability are not guaranteed.</p><a href="https://developers.openai.com/commerce/guides/submit-product-feeds" target="_blank" rel="noreferrer">OpenAI feed specification ↗</a></article>
     <article><b>Google Search & Gemini</b><p>Use accurate Product/Offer structured data on product pages and submit the paid-ads XML feed through Google Merchant Center where eligible. Merchant Center may still require category-specific condition, shipping, or identifier attributes. Structured data improves machine readability; it does not guarantee AI Overview or Gemini placement.</p><a href="https://merchants.google.com/" target="_blank" rel="noreferrer">Google Merchant Center ↗</a> · <a href="https://developers.google.com/search/docs/appearance/structured-data/merchant-listing" target="_blank" rel="noreferrer">Product structured data ↗</a></article>
     <article><b>Claude</b><p>Keep public product pages accessible to search and user-directed crawlers. Do not block relevant Claude search/fetch crawlers in robots.txt or at the CDN.</p><a href="https://support.claude.com/en/articles/8896518-does-anthropic-crawl-data-from-the-web-and-how-can-site-owners-block-the-crawler" target="_blank" rel="noreferrer">Anthropic crawler guidance ↗</a></article>
     <article><b>Other AI assistants</b><p>Provide clean canonical product URLs, factual product descriptions, current prices, availability, sitemap coverage and an optional llms.txt catalog index.</p></article>
    </div>
    {data?.config.storeCountry && data.config.storeCountry !== "US" && <div className="scf-alert error">Your store country is {data.config.storeCountry}. OpenAI’s current standard file-upload path is US-focused; confirm your merchant’s market and currency eligibility in Business Hub before submitting this JSONL feed. Do not assume the file alone will activate ChatGPT Shopping.</div>}
    <div className="scf-actions scf-feed-actions"><button className="button button-primary" disabled={Boolean(busy)} onClick={()=>void action("token")}>{busy==="token"?"Generating…":data?.config.hasFeedToken?"Rotate feed token":"Enable feeds & create token"}</button>{data?.config.feedEnabled&&<button className="button button-secondary" disabled={Boolean(busy)} onClick={()=>void action("disable")}>Disable public feeds</button>}</div>
    {token&&<div className="scf-token-box"><b>Copy these feed URLs now. The access token is shown only once.</b><p>OpenAI-compatible JSONL discovery feed</p>{feedUrls.map(item=><div className="scf-url-row" key={item.url}><span>{item.label}</span><code>{item.url}</code><button onClick={()=>void navigator.clipboard.writeText(item.url)}>Copy</button></div>)}<p className="scf-note">The paid-ads feed is separate from AI discovery. A product suppressed from paid ads remains eligible for organic discovery unless its product page is otherwise unavailable. The hosted llms.txt URL is on PageFixerAI; copy its content to your own storefront root as /llms.txt if you want it on your domain.</p></div>}
    <div className="scf-discovery-checklist"><b>Merchant-side steps still required</b><ol><li>Submit the JSONL discovery feed through Business Hub only after confirming your store country and currency are supported. OpenAI’s standard file-upload path currently defaults to the US; other markets require confirmation from OpenAI. In Google Merchant Center, schedule a fetch of the paid-ads XML feed URL for products that pass the firewall.</li><li>Add Product/Offer JSON-LD to the actual Shopify product template; feed publication alone does not inject schema into your storefront.</li><li>Review robots.txt and CDN rules so public product pages and images are crawlable.</li><li>Include product URLs in your storefront sitemap and keep visible product facts consistent with structured data.</li></ol><details className="scf-jsonld"><summary>Show recommended robots.txt allow rules</summary><p>Merge these rules with your existing robots.txt. Do not overwrite existing sitemap, disallow, or security directives.</p><button className="button button-secondary" onClick={()=>void navigator.clipboard.writeText(robotsSnippet)}>Copy crawler rules</button><pre>{robotsSnippet}</pre></details><details className="scf-jsonld"><summary>Show Shopify Product structured-data snippet</summary><p>Copy this into a new snippet named scf-product-jsonld.liquid, then render it inside the head of your theme layout. Review it against your theme and validate the live product page before publishing.</p><button className="button button-secondary" onClick={()=>void navigator.clipboard.writeText(shopifyJsonLdSnippet)}>Copy Liquid snippet</button><pre>{shopifyJsonLdSnippet}</pre></details></div>
   </section>
   <section className="scf-panel"><div className="scf-section-head"><div><span className="scf-kicker">05 / AUDIT TRAIL</span><h2>Recent feed syncs</h2><p>Operational history for this isolated module.</p></div></div>{(data?.logs||[]).map(log=><div className="scf-log" key={log.id}><b>{log.status}</b><span>{log.productsSeen} read · {log.productsEligible} eligible · {log.productsSuppressed} suppressed</span><time>{new Date(log.startedAt).toLocaleString()}</time>{log.errorCode&&<small>{log.errorCode}</small>}</div>)}</section>
  </div>
 </main>;
}
function ProductRow({product,onSave}:{product:Product;onSave:(p:Product,f:{costOfGoods:string;shippingCost:string;returnRatePercent:string;unitsSold30d:string;daysSinceLastSale:string})=>Promise<void>}){
 const [cogs,setCogs]=useState(product.costOfGoods||""),[shipping,setShipping]=useState(product.shippingCost||""),[returns,setReturns]=useState(product.returnRatePercent||""),[units,setUnits]=useState(product.unitsSold30d===null?"":String(product.unitsSold30d)),[days,setDays]=useState(product.daysSinceLastSale===null?"":String(product.daysSinceLastSale)),[saving,setSaving]=useState(false);
 return <article className="scf-product-row"><div className="scf-product-summary"><b>{product.title}</b><span>{product.price??"No price"} {product.currency||""} · Stock: {product.inventoryQuantity??"unknown"}</span></div><div className="scf-product-inputs"><label>COGS<input type="number" min="0" step="0.01" value={cogs} onChange={e=>setCogs(e.target.value)} placeholder="Required"/></label><label>Shipping<input type="number" min="0" step="0.01" value={shipping} onChange={e=>setShipping(e.target.value)} placeholder="Optional override"/></label><label>Return %<input type="number" min="0" max="100" step="0.1" value={returns} onChange={e=>setReturns(e.target.value)} placeholder="Required"/></label><label>Units sold / 30d<input type="number" min="0" value={units} onChange={e=>setUnits(e.target.value)} placeholder="Optional"/></label><label>Days since last sale<input type="number" min="0" value={days} onChange={e=>setDays(e.target.value)} placeholder="Optional"/></label><button className="button button-secondary" disabled={saving} onClick={async()=>{setSaving(true);await onSave(product,{costOfGoods:cogs,shippingCost:shipping,returnRatePercent:returns,unitsSold30d:units,daysSinceLastSale:days});setSaving(false);}}>{saving?"Saving…":"Save"}</button></div><div className="scf-decision"><span className={"scf-status "+product.decision.status.toLowerCase()}>{product.decision.status.replace("_"," ")}</span>{product.decision.marginPercent!==null&&<b>Margin {product.decision.marginPercent.toFixed(1)}%</b>}<small>{product.decision.reasons.join(" ")||"Passed configured rules."}</small></div></article>;
}
