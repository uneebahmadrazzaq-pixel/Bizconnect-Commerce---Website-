# Team access

People sign in at `team-access.html` and choose **Admin Panel** or **Team Member Access**. The database decides what each person can open, see and do. Hidden buttons and menus are only a convenience.

## Everyday tasks (Admin Panel)

Open **People** and click someone's name. Their details, permissions, records, account and history are all on that page.

- **Add someone:** People → Add person. Email the invitation, or create a link and send it yourself. If they signed up themselves, press Approve and choose their access on the same page.
- **"Email not confirmed":** press Resend email. If you know the account is theirs, a Super Admin can press Confirm email instead, then approve them.
- **Add an admin:** set User type to Admin (Super Admin only). Then give them permissions; a new admin starts with none.
- **Give access:** choose a role, then tick or untick boxes for that person. Personal changes are kept on top of the role.
- **Choose which records they see:** on the same page. Until it is set, a person sees only records they added.
- **Forgotten password:** Email password reset, or Create password link (Super Admin only). Send a link only to its owner: whoever opens it controls the account.
- **Stop access:** Suspend keeps their settings. Remove access clears them. Both apply immediately, and their records are kept.
- **Delete account** (Super Admin only) cannot be undone. Records they added stay but belong to no one.
- **Teams:** create, rename and delete them in Teams. A team with people in it cannot be deleted.
- **See what happened:** the History buttons on a person's page, or Activity Log and Permission History for everyone.

A page works only when "Open this module", the page's View box and the action itself are all ticked. Ticking an action ticks the View boxes for you.

- **eBay accounts:** what each person can do in each eBay account is set under eBay Reports & Listing → Team.

## Rules that cannot be switched off

- The last active Super Admin cannot be suspended, changed or removed.
- Admins manage team members only. They can give or take away only what they hold themselves.
- New modules and pages are denied to everyone except Super Admins until granted.
- History entries cannot be edited or deleted from the website.
- Approving and rejecting happens on the website. The Google Sheet shows the decision but cannot make it.
- A decided product can be changed only by someone who can approve products.

## Adding a page for developers

1. Register it in Module Management. Its key is the module key plus its name, for example `listings.drafts`.
2. In the page, use `<html data-access-page="listings.drafts">`, load `access-control.css`, the Supabase library and `access-control.js`, and load page scripts with `<script type="text/access" src="...">`.
3. Mark buttons with `data-access="listings.drafts:edit"`.
4. Protect the data. Tables need row level security using `access_check('listings.drafts', 'view')` and `access_row_visible(...)`. **Registering a page does not protect its data by itself.** Revoke the default access on every new table and function from `anon` and `authenticated` first.

## Release order

1. Run `access-control.sql`, then `admin-account-control.sql`, in the Supabase SQL editor.
2. Deploy `research-nightly-sync` (`research-sync-worker.ts`, `ebay-browse.ts`, `research-sync-fields.json`) and `team-admin` (`team-admin.ts`). **Verify JWT must be off for both**; they check the session themselves.
3. Publish the website.

To undo, run `access-control-rollback.sql` and put back the previous function and website.
