# CoreBank Marketplace addition

The existing banking application is retained. A marketplace has been added at `/market`.

## Marketplace features
- Public product catalogue with search and category filters.
- Eleven supplied product photographs with suggested product names and descriptions.
- Prices use USD. Products without verified specifications/pricing display **Request a quote** rather than an invented price.
- Shopping cart and order-enquiry submission; no payment processing is connected.
- Admin-only product creation, editing, deletion, image upload, visibility and Available/Sold Out controls.
- Admin order-enquiry list and status updates.

## Run locally
1. In the project root, run `npm install --prefix backend` and `npm install --prefix frontend`.
2. In `backend`, copy `.env.example` to `.env` and enter your own database URL and strong secrets.
3. In one terminal run `npm run dev:backend` from the project root.
4. In another terminal run `npm run dev:frontend` from the project root.
5. Open the Vite URL and select **Marketplace** in the landing-page footer, or visit `/market`.

The backend migration creates the marketplace tables automatically, and startup seeds the eleven supplied catalogue items once. Admin product controls require a signed-in account with the `ADMIN` role.

## Before launch
- Confirm each product's exact model, dimensions, material, pressure rating, condition and quantity.
- Enter verified USD prices in Admin → Marketplace → Manage products. Until then, the catalogue requests a quote.
- Configure a valid production database, secure JWT secret, CORS origin and admin credentials.
- Review and rotate any credentials that were previously included in the uploaded project archive.
