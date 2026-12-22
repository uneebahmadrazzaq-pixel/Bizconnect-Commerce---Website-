# Team access

People sign in at `team-access.html` and choose **Admin Panel** or **Team Member Access**. The database decides what each person can open, see and do. Hidden buttons and menus are only a convenience.

## Everyday tasks (Admin Panel)

- **Add someone:** User Management → Add team member. They get an email link to choose a password. If they signed up themselves, press Approve.
- **Add an admin:** Admin Management → Add admin (Super Admin only). Then give them permissions; a new admin starts with none.
- **Give access:** create a role in Role Management and assign it, or tick boxes for one person in User Permissions. Personal changes are kept on top of the role.
- **Choose which records they see:** Data Access. Until it is set, a person sees only records they added.
- **Stop access:** Suspend keeps their settings. Remove clears them. Both apply immediately, and their records are kept.
- **See what happened:** Activity Log and Permission History.

A page works only when "Open this module", the page's View box and the action itself are all ticked. Ticking an action ticks the View boxes for you.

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

1. Run `access-control.sql` in the Supabase SQL editor.
2. Deploy `research-nightly-sync` (`research-sync-worker.ts`, `ebay-browse.ts`, `research-sync-fields.json`) and `team-admin` (`team-admin.ts`). **Verify JWT must be off for both**; they check the session themselves.
3. Publish the website.

To undo, run `access-control-rollback.sql` and put back the previous function and website.
