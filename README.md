# Bizconnect Commerce

A responsive marketing website for TikTok Shop, eBay and Etsy account-management services.

## Files

- `index.html` — semantic site structure and content
- `styles.css` — responsive visual system and interactions
- `script.js` — navigation, scroll reveals, file selection and MC011 feedback validation

See `EBAY-HUB.md` for eBay Reports & Listing, and `TEAM-ACCESS.md` for people and permissions.

## Run locally

Open `index.html` in a browser or use any static web server.

## MC011 upload integration

The current MC011 form validates input, previews the selected video and saves a feedback draft in the visitor's browser. Before accepting real client uploads, connect the submit handler to authenticated object storage and a database/API. Do not commit private API keys to the repository.

## Deployment

This is a static site and can be deployed directly with GitHub Pages, Cloudflare Pages, Netlify, Vercel or any static host. Add the final custom domain only after DNS is ready.
