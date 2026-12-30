# Auction Platform

A student project: a platform where anyone can run an auction, from a simple car sale to a private auction with custom rules.

- [Requirements](docs/REQUIREMENTS.md)
- [Design](docs/DESIGN.md)

## Set up

You need [Node.js](https://nodejs.org) 22.18 or newer, [Docker Desktop](https://www.docker.com/products/docker-desktop/) and Git.

1. Install the libraries: `npm install`
2. Copy `.env.example` to `.env` and set your own `POSTGRES_PASSWORD` and `AUTH_SECRET`.
3. Start Docker Desktop, then start PostgreSQL, Redis and the test inbox: `npm run services:up`
4. Create the database tables: `npm run db:migrate`
5. Start the platform: `npm run dev`
6. Open <http://localhost:5173> and register. The confirmation email arrives in the test inbox, <http://localhost:8025>.

Press `Ctrl+C` to stop the platform and run `npm run services:down` to stop the services. Your data is kept.

The database keeps the password from its first start. Changing `POSTGRES_PASSWORD` later does not change it.

After pulling new changes, run `npm install` and `npm run db:migrate` again, and copy any new settings from `.env.example` to `.env`.

## Commands

| Command                    | What it does                                                            |
| -------------------------- | ----------------------------------------------------------------------- |
| `npm run dev`              | Run the API, worker and website, and reload on changes                  |
| `npm run check`            | Check formatting, types and code, then run the tests                    |
| `npm run format`           | Fix the formatting                                                      |
| `npm run test`             | Run the quick tests, which need nothing else running                    |
| `npm run test:integration` | Test the API, limits and emails with real PostgreSQL, Redis and Mailpit |
| `npm run test:e2e`         | Test the website in Chrome                                              |
| `npm run build`            | Build everything                                                        |
| `npm run db:generate`      | Create a migration after changing `apps/server/src/database/schema.ts`  |
| `npm run db:migrate`       | Apply new migrations to the database                                    |

The integration and website tests need Docker's services and use their own databases, so your data is safe. You can run them beside `npm run dev`.

## Addresses

| Service    | Address                            |
| ---------- | ---------------------------------- |
| Website    | <http://localhost:5173>            |
| API health | <http://localhost:3000/api/health> |
| Test inbox | <http://localhost:8025>            |

## Folders

| Folder               | Contents                               |
| -------------------- | -------------------------------------- |
| `apps/server`        | API and worker                         |
| `apps/web`           | Website                                |
| `packages/engine`    | Auction rules                          |
| `packages/contracts` | Types shared by the server and website |
