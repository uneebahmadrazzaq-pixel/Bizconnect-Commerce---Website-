# eBay Reports & Listing

Look around first: open `ebay-reports.html?sample=1` after signing in. It uses invented data and needs none of the steps below.

## Setting it up, once

Do these in order. Keep every key private: they go into Supabase, never into these files.

1. **Database.** In the Supabase SQL editor run `listings.sql` (skip it if it has been run before), then `ebay-hub.sql`. Each either finishes completely or changes nothing.
2. **eBay app.** At developer.ebay.com open your Production keys, then User Tokens → "Get a Token from eBay via Your Application". Add a redirect with the accepted address `https://www.bizconnectcommerce.com/ebay-connect.html`. eBay shows its **RuName**.
3. **AliExpress app.** At openservice.aliexpress.com create an app with Dropshipping access and the callback address `https://www.bizconnectcommerce.com/ebay-connect.html`. AliExpress has to approve it. Everything except "Get product" works without it.
4. **Secrets.** In Supabase → Edge Functions → Secrets add `EBAY_RUNAME`, `ALIEXPRESS_APP_KEY` and `ALIEXPRESS_APP_SECRET`. `EBAY_CLIENT_ID` and `EBAY_CLIENT_SECRET` are used already by the eBay search.
5. **Server functions.** Deploy `ebay-listings` (`ebay-listings.ts` as its main file, with `ebay-listings-tools.ts` beside it), and deploy `ebay-account-deletion` again. **Verify JWT must be off for both**; they check who is calling themselves.
6. **Website.** Publish the changed files.
7. **Connect.** Open Accounts → Connect account and sign in on eBay. The first sync reads one year of orders and can take several rounds of a minute each.
8. **Go live.** Listing on real accounts is off until a Super Admin presses "Switch on" on the Accounts page. Prepare one listing and list it first as a trial.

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
