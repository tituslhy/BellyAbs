# BellyAbs

A mobile-first food diary with Bao, a xiao long bao who loves a good meal. Log meals, caffeine and out-of-pocket costs together. Review your day on Today, search the Journal or tap a bar in Trends to revisit a day.

## Run locally

Use Node.js 22 and npm. Run `npm ci`, then `npm run dev`. Open [BellyAbs on this computer](http://127.0.0.1:4173/). The command builds once and serves the generated assets on loopback. Rebuild with `npm run build` after edits. Close all tabs for this origin and reopen to activate a downloaded offline update.

Try a Quick add tile, enter the full price, choose a portion and save. Tap a meal to edit or delete it. You can also enter your own foods with the plus button. Save frequent orders as favourites. Tap Bao for quick questions about your logs. Set a birthday under You to get a birthday greeting.

## Local diary milestone

The diary lives in IndexedDB in the current browser profile and origin. Keep using the same URL. Under You, download a JSON copy for your records before clearing site data. The file includes your preferences and meal history. Import and cross-device sync are future work. Local features work without API credentials.

### Estimate from text

Tap **+**, type a description with an optional price in **Name**, then tap **Estimate from text**. Try “Doom 2 piece meal $12”. The app checks exact favourites and local recipes first, including the [KFC Singapore meals](https://www.kfc.com.sg/menu) with [third-party calorie estimates](https://halalcrowd.sg/menus/kfc/). Check the portion, adjust any values and tap **Save entry**. A manually entered amount takes priority over the description. Menu prices never determine your spending.

When a local match is missing, **Ask Bao online** is optional. It sends the remaining meal description to OpenAI, where GPT-6 Luna can search the web. Charges may apply. The server uses `OPENAI_API_KEY` from its process environment. To explicitly load a local .env file yourself, stop the preview, run `npm run build` and then `npm run start:ai` on the same port. Keep this server on loopback.

Nutrition fields describe a full serving. The diary multiplies them by the fraction consumed. It keeps the entire amount paid, including S$0 for a gift. A dash indicates missing data and an asterisk flags an incomplete sum. Daily and weekly totals describe logged entries only.

### Quick add estimates

Adjust the figures to match your serving. The three example recipes use published nutrition tables as rough references.

- [Chicken rice](https://singaporecalorie.com/singapore/foods/hawker/hainanese-chicken-rice-sg) uses 323 g of edible steamed chicken rice.
- [Kaya toast](https://singaporecalorie.com/singapore/foods/hawker/kaya-toast-sg) uses a 94 g portion with butter.
- [Kopi C siu dai](https://singaporecalorie.com/singapore/foods/hawker/kopi-si-siu-dai) uses the table for a 200 ml serving. The caffeine estimate scales [SingHealth's generic brewed coffee reference](https://www.healthxchange.sg/food-nutrition/food-tips/caffeine-what-women-should-know) of 133 mg per 240 ml to roughly 110 mg. Local preparation and strength vary considerably. Clear the field to leave it unknown.

## Checks

Run `npm run check`, `npm test` and `npm run build`. With Google Chrome installed, run `npm run smoke` to test a disposable browser profile on a temporary port. The test writes screenshots to the system temporary directory.

See the [product brief](docs/PRODUCT.md) for the first release and [AGENTS.md](AGENTS.md) for guidance on contributing with a coding agent.
