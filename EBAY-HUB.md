# eBay Reports & Listing

## Setting it up, once

Sign in as a Super Admin and open **eBay Reports & Listing → Setup**. It checks each step itself, gives you the scripts to copy, and opens the right page in Supabase or on eBay:

1. **Install the database.** Copy database script, paste it into the Supabase SQL editor, Run.
   If accounts do not sync by themselves afterwards, run this once more in the SQL editor, so that the scheduler notices the jobs: `select cron.schedule(jobname, schedule, command) from cron.job where jobname in ('ebay-hub-sync', 'ebay-listing-sync');`
2. **Deploy the server function.** Copy ebay-listings into a new Edge Function with that name, and replace the code of `ebay-account-deletion`. **Verify JWT must be off for both**; they check who is calling themselves.
3. **Add the eBay app keys.** The redirect on eBay (RuName) must send people to `https://www.bizconnectcommerce.com/ebay-connect.html`. Its name is in `ebay-listings.ts`; the secret `EBAY_RUNAME` replaces it. `EBAY_CLIENT_ID` and `EBAY_CLIENT_SECRET` are used already by the eBay search.
4. **Connect an eBay account.** The first sync reads one year of orders and can take several rounds of a minute each.
5. **Test each account.** Reads one small thing from every area and changes nothing.
6. **Allow live listing.** Off until you switch it on. List one trial item first.

## New Listing

- Paste the eBay competitor link and the AliExpress link and press Make listing. AliExpress does not let our server read its pages, so the Chrome helper in `aliexpress-helper` opens the product in a quiet tab of the person's own browser, reads it and closes it. It starts as soon as the link is pasted. Only if AliExpress asks to check that someone is a person does the tab come forward; they do that themselves. Each person adds the helper once: the New Listing page shows the steps and offers `aliexpress-helper.zip`. After changing the helper, raise its version and make the zip again.
- Item specifics: AliExpress first, then the competitor, and the rest stays empty. Brand, MPN, codes, model and country are never taken from the competitor; they are shown as a hint.
- ChatGPT needs an OpenAI API key, saved on the Setup page. A specific that ChatGPT finds is only used when its words really are in one of the two texts.
- **Main picture:** it gets its logos by itself: a flag emblem with the stock of the account's country (UK, USA, Germany and so on) and a Free Shipping label (`ebay-listing-logos.js`). They go in the emptiest corners, and a product on white gets a little more white around it when there is no room. “Logo colour” goes through six colour sets, “No logos” brings the plain picture back. Free Shipping goes when the chosen postage policy is not free, and the emblem goes when the item location is another country. eBay's picture policy bans added text on photos, so “No logos” is the choice that follows the rules.
- **Description:** the heading and first sentence always use the listing title and change with it. Without ChatGPT it is made from the supplier's own points and AI overview plus every fact that both pages give.
- **Usual values for a new listing:** the title is the competitor's, multi-buy is 1%, 2% and 3% for 2, 3 and 4 or more (not for listings with options, where eBay does not use it), and the ad rate is 4%. All can be changed in the form; the starting values are `sell` in `ebay-account-listing.js`.
- **Order of the form:** the same as eBay's advanced listing tool: photos, title (with subtitle and SKU), category (with second category), specifics (with EAN, UPC, ISBN), condition, description, pricing (with VAT, payment policy, buyer limit, start time, private listing, multi-buy, offers), postage and package, preferences (location and returns), sell it faster (advert).
- **Description:** six designs with 4, 5 or 6 pictures and one without, or your own HTML.
- `ebay-listing-studio.sql` holds the database part, and `ebay-listing-studio-rollback.sql` undoes it.

Keys go into Supabase secrets, never into these files.

## UK and US accounts, worked on from Pakistan

- After an account is connected, only the server talks to eBay, with the permission that the owner gave. eBay does not see the computers of the team.
- The sign-in on eBay is the one step done in a person's own browser. Use **Create a link for the owner**: it works once, for 48 hours, and the owner opens it on the computer they normally use. No password is shared.
- The permission lasts about 18 months. It ends earlier if the owner changes the eBay password or username, or removes the app on eBay. Then make a new link.
- eBay can ask any seller to confirm their details. The registered name, address and bank must be the real owner's.
- Whoever also needs to open eBay itself should be invited by the owner through eBay's Team Access.

If eBay answers the sign-in with "invalid scope", the app has not been given one of the permissions in `ebay-listings.ts`. Ask eBay for it, or add a secret `EBAY_SCOPES` with the permissions it does have, separated by spaces. The parts without permission show a message, and the rest keeps working.

## Google Sheet

1. In the sheet open Extensions → Apps Script, paste `ebay-orders-sheet.gs`, save, and run `setupOrders`. Copy the key.
2. Deploy → New deployment → Web app, "Execute as: Me", "Who has access: Anyone". Copy the address.
3. In the account open Orders → Link Google Sheet and paste both.

One sheet can serve every account; each gets its own tab. The team fills in the green columns: supplier order number, supplier cost, carrier and tracking number. They reach the website at the next sync. Buyer addresses are not written to the sheet.

## How things are counted

- **Tracking pending:** ordered from the supplier, or marked as dispatched, without a tracking number.
- **Not delivered yet:** dispatched, and eBay has no delivery date. Parcels are followed for 90 days.
- **INR and returns in 7, 14 and 30 days:** by the day the buyer opened them.
- **Supplier refund:** when a return opens on an order with a supplier order number, it becomes "waiting" until someone chooses received or refused.
- **Net profit:** sales − refunds − eBay fees − ads − postage labels − supplier costs + supplier refunds − expenses. An order without a supplier cost makes profit look too high; Reports says how many there are.
- **Shares:** the agency percentage of net profit goes to the agency, the rest to the client. A loss is not shared.
- **Bank Check:** a payout matches a bank line with the same amount up to 7 days later. Fees taken by the bank, or several purchases paid as one amount, show up as differences to look at.

## Automatic messages

Nothing is sent until a template is switched on. Each buyer gets each template once, and only for what happens after it was switched on. Only the first message of a conversation is answered automatically.

## People

Team → Change sets what a person can do in one account. People are still added and approved in the Admin Panel. A person who can prepare listings but not publish them sends each one for approval.

## Undoing it

Run `ebay-hub-rollback.sql` and put back the previous website and functions. Collected data is kept.

## Speed

- `site-cache.js` keeps the website's own public files in the browser, opens them at once and fetches the newest version behind them. When a page was published again, it reloads itself once, unless someone is working in it. Nothing from the database passes through it. After changing a file, still raise its `?v=` in the pages that use it.
- `access-control.js` opens a page with the access of the last visit (up to 12 hours old) and checks the real one straight after. The database checks every request by itself.
- The eBay pages show the figures of the last visit in the same tab until the new ones arrive.
- Server functions are called with `forceFunctionRegion=ap-south-1`, next to the database in Mumbai. If the project ever moves, change it in `access-control.js`.
