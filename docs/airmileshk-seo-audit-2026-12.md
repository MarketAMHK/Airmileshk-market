# AirMilesHK.com — SEO, AI search and content audit

**Date:** 5 December 2026 · **Scope:** all 130 pages in airmileshk.com/sitemap.xml, plus robots.txt, llms.txt, structured data, speed and search visibility.

## Summary

The site is in good shape technically, far better than most broker sites. Every page loads (130/130), each has one H1, a correct canonical tag, social tags and structured data. AI crawlers are allowed, there is a detailed llms.txt, and pages load fast (first content in about 1 second, with almost no layout shift).

So this is a **tune-up, not a rebuild**. The biggest wins are:

1. **The brand doesn't show up as one company online.** Trustpilot uses a different name, domain and address.
2. **Titles and descriptions get cut off in Google** on about half the pages.
3. **Several pages compete for the same search**, so Google has to guess which one to rank.
4. **Prices disagree between pages.** This matters most for AI answers, which quote the numbers.
5. **The Chinese pages are thin and few**, which is the biggest content gap for Hong Kong.

---

## 1. What's already good (keep it)

| Area | Status |
|---|---|
| Pages working | 130/130 return 200; www, http and airmiles.hk all redirect to https://airmileshk.com |
| Security headers | HTTPS + HSTS, nosniff, frame and referrer policies |
| Canonical tags | Correct on every page |
| H1 | Exactly one per page |
| Structured data | 129/130 pages: Product/Offer on programme pages, FAQPage, BreadcrumbList, Article on blog posts, Organization |
| Social sharing | og: and twitter: tags on every page |
| AI crawlers | GPTBot, ClaudeBot, PerplexityBot, Google-Extended and others explicitly allowed |
| llms.txt | Present and detailed: prices, services, key pages |
| Speed (home page, measured) | First content ≈ 1.0s, layout shift 0.03, 3 images, little script |
| Content depth | Most English pages 700–2,000 words; 82 pages have tables; 47 blog posts all show dates |
| Internal links | No broken internal links; every page has at least 2 links pointing to it |
| Bing | Verified (msvalidate tag present) |
| Marketplace | Linked from 124 pages |

---

## 2. Fix first (high impact)

### 2.1 One consistent company identity (brand and entity)
- Searching **"airmileshk"** returned Trustpilot, MoneyHero and SCMP, **but not airmileshk.com itself**.
- Trustpilot lists the business as **"Airline Miles Brokers"** on the **airmiles.hk** domain, with the address **"253 houston center"**.
- The site says **AirMilesHK.com / SAL Limited, 1016, 10/F, Houston Centre, 63 Mody Road, Kowloon**.

Search engines and AI tools join these up by matching name, address and website. Right now they don't match.

**Do:**
- **Trustpilot:** change the company name to AirMilesHK, set the website to airmileshk.com (keep airmiles.hk as an alias) and correct the address. Trustpilot's business settings allow this.
- **Create a Google Business Profile** for AirMilesHK at the Houston Centre address, with category "Travel agency" or similar, and get reviews there too.
- **Create or clean up LinkedIn, Facebook and Instagram profiles** with the same name, address and website.
- **Add every profile to `sameAs`** in the Organization schema. Today it lists only Trustpilot and WhatsApp.
- **Google Search Console:** there's no Google verification tag in the page code. If it isn't verified by DNS, verify it and submit the sitemap. Bing is already verified.

### 2.2 Titles too long (40+ pages)
Google shows about 55–60 characters. Over 40 pages are longer than 65, up to 95. The keyword stays, but the selling point gets cut off.

| Page | Now (length) | Suggested |
|---|---|---|
| blog/book-singapore-airlines-award-tickets | 95 | Book Singapore Airlines Awards Without KrisFlyer Miles |
| blog/what-are-amex-points-worth-2026 | 88 | What Are Amex Points Worth? (2026 Cash Values) |
| blog/do-miles-expire-… | 86 | Do Airline Miles Expire? Rules for 4 Programmes |
| sell-qantas-miles | 81 | Sell Qantas Points for Cash, Paid Fast \| AirMilesHK |
| star-alliance-gold | 78 | Star Alliance Gold for 2 Years: $1,399 \| AirMilesHK |
| emirates-skywards-miles | 72 | Buy Emirates Skywards Miles from 2.15¢ \| AirMilesHK |

**Rule for every page:** keyword first, then a price or benefit, then "| AirMilesHK". Aim for 50–60 characters. Drop "| AirMilesHK" where it pushes the title past 60.

### 2.3 Meta descriptions: broken and overlong
60 pages fall outside the 110–160 character range. Fix the broken ones first:

| Page | Characters | Problem |
|---|---|---|
| blog/marriott-explore-rate-guide | **8** | Effectively missing |
| blog/what-are-airline-miles-worth-2026 | **32** | Too short |
| etihad-guest-miles | 52 | Too short |
| sell-krisflyer-miles | 58 | Too short |
| sell-united-miles | 66 | Too short |
| blog/airline-miles-price-index | 67 | Too short. This is the most quotable page on the site |

Then trim the 19 pages over 190 characters, such as marriott-discounted-stays-guide (226), sell-amex-points (221) and etihad-business-class-deals (219), to about 155. Put the price in the first 100 characters.

### 2.4 Pages competing for the same search (cannibalization)
These pairs target almost the same keyword, sometimes with nearly identical titles, so Google splits ranking signals between them:

| Pages | Problem | Fix |
|---|---|---|
| /star-alliance-gold + /blog/buy-star-alliance-gold | Same offer, near-identical titles ("$1,399 December… 2 Years") | Make the blog post "How Star Alliance Gold via Turkish works (and the risks)" and link to the service page for buying. Or merge it and 301 to the service page |
| /marriott-points-stays + /blog/marriott-discounted-stays-guide | **Identical titles** ("Marriott Bonvoy Discounted Stays — Up to 60% Off") | Give the blog its own angle: "9 hotels checked: when point-funded stays beat cash" |
| /blog/etihad-business-class-deals + /blog/etihad-business-class-under-1500 | Same routes and prices | Merge into one stronger page and 301 the other |
| /hilton-honors-status + 2 Hilton blog posts | 3 pages on Diamond benefits | Blog posts = benefits comparison; service page = buy. Cross-link with "Buy Diamond →" |
| /blog/what-are-airline-miles-worth-2026 + /blog/should-you-sell-your-miles | Same question | Merge, or make the second a short decision guide linking to the first |
| /emirates-skywards-miles + /blog/buy-skywards-miles-cheap | Both "buy Skywards" | Blog post = "5 ways to buy Skywards (comparison)", linking to the service page as the one to rank for "buy" |

### 2.5 Prices disagree between pages (critical for AI answers)
AI assistants quote numbers directly. When pages disagree, they either pick one at random or don't cite the site at all.

| Programme | Mentions found | Problem |
|---|---|---|
| Emirates Skywards | 2.15¢ ×12, **2.2¢ ×4** | The blog title and blog index say 2.2¢; every other page says 2.15¢ |
| Cathay / Asia Miles | 1.75¢ ×12, 2.00¢ ×9 | 1.75¢ is the miles price and 2.00¢ the award-ticket rate, but many sentences don't say which |
| KrisFlyer | 1.60¢ ×11, 1.65¢ ×3 | Same: miles price vs award rate |

**Do:**
- Change the Emirates blog post to 2.15¢, or move all pages to 2.2¢.
- Always label the two prices: "buy miles: 1.75¢ per mile" vs "award ticket booked for you: 2.00¢ per point".
- Ideally, pull prices from one data file into every page, so a price change updates everywhere at once.

---

## 3. Fix next (medium impact)

### 3.1 Chinese (zh-HK) content is the biggest content gap
- There's only the Chinese home page plus 5 programme pages (Cathay, Emirates, Singapore, Qatar, BA), at about 1,000 Chinese characters each. That's much thinner than the English versions at 1,000–1,400 words.
- There are no Chinese pages for selling miles (賣里數 / 出售里數 / 收購里數), hotel status, award tickets, or any blog guides.
- The Chinese home page has no structured data, and the Organization schema lists only English under `availableLanguage`.

**Do, in this order:**
1. Chinese "sell miles" page, plus Cathay/Asia Miles selling (賣Asia Miles)
2. Expand the 5 existing Chinese pages to full length
3. Chinese hotel status page
4. Chinese pages for the top 5 English blog guides, starting with the price index and "what are miles worth"

Add hreflang pairs for each new page, as the 5 existing ones already have.

### 3.2 Templated "sell" pages share too much text
- Between two sell pages, 53–63% of sentences are identical: Delta vs United 58%, SAS vs Finnair 63%, Chase vs Citi 53%.
- Between buy-programme pages it's about 44%: Delta vs United.

Google treats near-duplicate, mass-produced pages as low value. **Add 200–300 unique words to each one:**
- that programme's payout table
- its expiry rules
- its specific risks, e.g. Delta's account-sharing rules
- a worked example ("150,000 Delta miles → US$X")
- one FAQ unique to that programme

### 3.3 Expertise and trust signals (E-E-A-T)
- All 47 blog posts have the author "Organization: AirMilesHK". Google's quality guidelines value content from identifiable experts, especially for money topics like this.
- **Do:**
  - Add a named author or editor with a short bio page: years in the industry, programmes handled. A consistent pen name tied to a real person works too.
  - Add "Reviewed by…" and "How we set prices" (methodology) to the price index.
  - Show company registration details on the About page.

### 3.4 Show the content is current
- Only 11 pages show a visible "Updated" date. Price pages should all say **"Prices checked 5 Dec 2026"**, near the price table. This helps both users and AI tools.
- Stale items found:
  - llms.txt still says the business-class prices were "updated 2026-08-05".
  - The AAdvantage blog post links with the text "Best Uses of Emirates Skywards Miles **in 2025**".
  - 12 blog posts were last updated in June 2026. Refresh them with current award prices and changes.

### 3.5 Sitemap
- **/alaska-airlines-mileage-plan** is linked from other pages but missing from the sitemap. Add it.
- Only update `lastmod` when a page actually changes. Google ignores lastmod values that change every day.

---

## 4. AI search (ChatGPT, Perplexity, Google AI Overviews, Claude)

Already strong: crawlers allowed, llms.txt, FAQ schema, tables and published prices. To get cited more:

1. **Tidy llms.txt.** After "Key pages" it turns into loose bullets with no headings. Restructure it into Pricing / Buy miles / Award tickets / Hotel status / Sell miles / Guides / Policies & risks. Remove offers that expire, such as the December Star Alliance price, or update the file monthly.
2. **Start each page with a 2–3 sentence answer.** For example: "AirMilesHK sells Emirates Skywards miles at 2.15¢ per mile (volume from X), delivered to your own account, usually within an hour." AI tools mostly quote the first clear answer on a page.
3. **A "Company facts" page.** Founded 2010, SAL Limited, Hong Kong + US entities, countries served, payment methods, Trustpilot rating, contact details. Tools quote this kind of page when asked "is AirMilesHK legit?"
4. **Get mentioned on other sites.** For "buy Asia Miles broker", answers draw on Point Hacks, One Mile at a Time, MileLion, MoneyHero, SCMP and finlywealth. Pitch the monthly **Airline Miles Price Index** to HK finance and travel media (SCMP, MoneyHero, MoneySmart) as a data story. A single mention there does more for AI answers than any on-site change.
5. **Keep the risks page prominent.** AI answers about brokers always mention the programme-rules risk, so being the honest source makes you the safe one to cite. You already have this, so link it from more pages.

---

## 5. Smaller fixes (low effort)

| Item | Detail |
|---|---|
| Logo file | logo.png is 101 KB at 800 px wide but shown at about 111 px. Export a 240 px WebP (about 8 KB) |
| Social image | Every page uses the same og-image.jpg. Per-page images (programme name + price) get more clicks when shared on WhatsApp, which matters for this business |
| Home page H1 | "Fly Business Class. At a fraction of the cash price." has no main keyword. Try "Buy airline miles. Fly business class for a fraction of the price." |
| Organization schema | Add Chinese to `availableLanguage`, the new profiles to `sameAs`, and the US entity address |
| Reviews markup | Don't add your own aggregateRating stars from Trustpilot to your pages. Google treats self-hosted review stars as against its rules for this kind of business |

---

## 6. New content worth adding (only for programmes you actually trade)

- Programmes with no page today that Asian travellers search for: **Avianca LifeMiles, Korean Air SKYPASS, EVA Air Infinity MileageLands, China Airlines Dynasty Flyer, Virgin Australia Velocity**.
- Hong Kong angle: "Asia Miles vs Avios for Hong Kong flyers", "Cathay membership changes explained", "Best award routes from Hong Kong under 50,000 miles".
- Buyer trust: "How to check a miles broker is legitimate (checklist)". It ranks for broker-safety searches and naturally features you.
- Keep the **monthly price index** going and promote it. It's your most linkable asset.

---

## 7. Suggested order

| Week | Work |
|---|---|
| 1 | Trustpilot name, domain and address · Google Business Profile · Search Console check · fix the 6 broken descriptions · Emirates 2.15¢/2.2¢ · add Alaska to the sitemap |
| 2 | Rewrite the 40 long titles and trim descriptions · resolve the 6 competing page pairs (merge + 301 where noted) |
| 3–4 | Unique sections on sell pages · visible "Prices checked" dates · tidy llms.txt · named author and bio |
| 5–8 | Chinese sell page + expanded Chinese programme pages · Company facts page · price index media pitch |

*Method: crawled all sitemap URLs; checked titles, descriptions, canonical tags, headings, hreflang, structured data, images, word counts, internal links and duplicate text with scripts; measured home page speed in a real browser (Google PageSpeed's API was over its daily limit); checked search visibility for brand and main keywords.*
