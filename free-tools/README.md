# DagangOS Free Tools

Browser-based business and marketplace calculators plus a local PDF workspace. The launch experience groups the tools into three workspaces, with Indonesian as the default language and IDR as the default currency.

## Run locally

Requires Node.js 20.19 or later and npm.

```powershell
npm install
npm run dev
```

Create the static deployment bundle with `npm run build`. The generated `dist` directory can be served by a static host. The included `_headers` file sets security headers on Cloudflare Pages.

## Included modes

Business Calculator: HPP per unit, food cost, menu pricing, selling price, profit margin, and break-even point.

Marketplace Calculator: Shopee, Tokopedia, TikTok Shop, Lazada, and Custom Marketplace profile labels use one fee calculation. No marketplace rates are preset. Enter commission, affiliate, and service rates explicitly, including `0` when a fee does not apply. Verify fee rates and bases in the marketplace seller center.

PDF Workspace: merge, split by page range, lossy image-based compression, camera capture to PDF, images to PDF, one-page PDF to PNG, reorder, rotate, visual text signature, and text watermark. Processing uses bundled `pdf-lib` and PDF.js packages in the browser. No document upload endpoint or analytics is included.

## Source and license review

The owner-provided source list was checked against the repository pages. The following repositories declare MIT licenses and cover related functionality:

- [arungupta1526/pdf-tools](https://github.com/arungupta1526/pdf-tools) — local PDF toolkit. Its README lists the requested page, image, watermark, signature, and compression operations. Its code was not imported into this project because the development environment could not reach GitHub.
- [Mordddd/marketplace-fee-calculator](https://github.com/Mordddd/marketplace-fee-calculator) — Indonesian marketplace calculator. Its README describes SQLite, server actions, product/history features, and 2026 fee profiles. Those backend features are outside this static application, and its marketplace rates are not copied or treated as verified.
- [Open-Pantry-Tech/food-cost-calculator](https://github.com/Open-Pantry-Tech/food-cost-calculator) — food-cost and menu-pricing reference.
- [DGSConsulting/Break-Even-Analysis-Calculator](https://github.com/DGSConsulting/Break-Even-Analysis-Calculator) — break-even calculation reference.

These repositories were used as feature and formula references only. No source files from them were copied. The application logic was implemented against the DagangOS PRD.

## Third-party packages

- `pdf-lib` 1.17.1 — MIT License. See [its repository license](https://github.com/Hopding/pdf-lib/blob/master/LICENSE.md).
- `pdfjs-dist` 4.10.38 — Apache License 2.0. See [its repository license](https://github.com/mozilla/pdf.js/blob/master/LICENSE).
- `vite` 6.3.5 — MIT License. See [its repository license](https://github.com/vitejs/vite/blob/main/LICENSE).

Package license files are retained in `node_modules` after installation and their code is bundled from those local packages during the build. No runtime CDN imports are used.

## Scope limits

Marketplace rates are user assumptions and may not match a final settlement. The PDF sign feature adds a visible text signature and is not a cryptographic signature. PDF compression rasterizes pages and can remove selectable text, links, forms, and accessibility structure; it requires explicit consent. Scanning requires camera permission and captures full frames without crop correction. PDF-to-image exports one page at a time. Browser memory and supported PDF features vary by device.
