# role-based-campaign-management

Role-based ad campaign management app (Next.js + AWS DynamoDB).

## Stack

- **Next.js 16** (App Router, RSC, route handlers)
- **AWS DynamoDB** — single-table design (`pk`/`sk`), AWS SDK v3
- **Tailwind CSS 4**, React Query, zod validation

## Data model

All entities live in one DynamoDB table (default `adcast`, key `pk`/`sk`):

| Entity | pk | sk |
| --- | --- | --- |
| User (login) | `user` | `name#<username>` |
| User (by id) | `user` | `id#<id>` |
| Sponsor / State / District / MSO / Channel / Campaign | `<type>` | `<id>` |
| Channel–district link | `chdist#<channelId>` | `<districtId>` |
| Channel–MSO link | `chmso#<channelId>` | `<msoId>` |
| Seed lock | `seed` | `lock` |

IDs are 24-char hex strings (same shape as the previous Mongo ObjectIds).

## Setup

```bash
npm install
cp .env.example .env   # fill in AWS credentials + SESSION_SECRET
npm run ddb:init       # creates the table and seeds demo data
npm run dev
```

Demo logins (seeded): `admin / admin123`, sponsor users `<username> / sponsor123`.

## Scripts

- `npm run dev` — dev server
- `npm run build` / `npm start` — production build & serve
- `npm test` — unit tests (in-memory DynamoDB fake, no AWS needed)
- `npm run ddb:init` — create table + seed against real AWS
- `npm run lint` / `npm run typecheck`

## AWS permissions

The app needs: `dynamodb:DescribeTable`, `CreateTable`, `GetItem`, `PutItem`,
`UpdateItem`, `DeleteItem`, `Query`, `Scan`, `BatchGetItem`, `BatchWriteItem`
on the table. On AWS Amplify Hosting, attach an IAM role with these permissions
to the SSR compute role and set `AWS_REGION` + `DYNAMODB_TABLE` env vars.
