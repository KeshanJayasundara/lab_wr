This is a [Next.js](https://nextjs.org) project bootstrapped with [`create-next-app`](https://nextjs.org/docs/app/api-reference/cli/create-next-app).

## Getting Started

First, run the development server:

```bash
npm run dev
# or
yarn dev
# or
pnpm dev
# or
bun dev
```

Open [http://localhost:3000](http://localhost:3000) with your browser to see the result.

You can start editing the page by modifying `app/page.tsx`. The page auto-updates as you edit the file.

This project uses [`next/font`](https://nextjs.org/docs/app/building-your-application/optimizing/fonts) to automatically optimize and load [Geist](https://vercel.com/font), a new font family for Vercel.

## Learn More

To learn more about Next.js, take a look at the following resources:

- [Next.js Documentation](https://nextjs.org/docs) - learn about Next.js features and API.
- [Learn Next.js](https://nextjs.org/learn) - an interactive Next.js tutorial.

You can check out [the Next.js GitHub repository](https://github.com/vercel/next.js) - your feedback and contributions are welcome!

## Deploy on Vercel

The easiest way to deploy your Next.js app is to use the [Vercel Platform](https://vercel.com/new?utm_medium=default-template&filter=next.js&utm_source=create-next-app&utm_campaign=create-next-app-readme) from the creators of Next.js.

Check out our [Next.js deployment documentation](https://nextjs.org/docs/app/building-your-application/deploying) for more details.

Developer: TMDissanayake



Developer:TMDissanayake
Developer:TMDissanayake

Nipuna Keshan



# Manage Report Formats - update (Phase 1)

Extract this zip INTO the project root (same level as package.json), overwrite when asked.

## New files
- lib/reportFormatConfig.ts                      default layout, constants, standards, formula resolver (pure)
- lib/reportFormatStore.ts                       database layer (versions, save, reset, restore, delete guard)
- app/api/manager/report-formats/route.ts        GET / PUT / POST API
- app/dashboard/manager/report-formats/page.tsx  "Manage Report Formats" page

## Changed files
- prisma/schema.prisma                           + ReportFormat, ReportFormatVersion
- lib/dailyReport.ts                             row mapping / formulas / constants / standards / labels now come from the format
- app/api/manager/reports/export/route.ts        exports with the format that was in force for the month
- app/api/manager/parameters/route.ts            DELETE is blocked (clear message) while a report row uses the parameter
- app/dashboard/manager/layout.tsx               sidebar item "Manage Report Formats"

## Steps
1. npx prisma db push        (adds the two new tables, nothing existing is touched)
2. npx prisma generate
3. npm run dev
4. Manager > Manage Report Formats  (version 1 is created automatically from the current layout)
5. Reports & Exports > export one month and compare with an export made before the update: it must be identical.