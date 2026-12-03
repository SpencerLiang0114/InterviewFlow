# Deploy InterviewFlow on localhost

Use this guide to run the production build on one computer. Docker runs PostgreSQL, Auth, Storage and Mailpit. The web app and coding judge each run in a terminal. Application emails are captured on disk.

## First start

Install Node.js 24 or later, pnpm 10.32.1, and Docker with a running engine. Run these commands from a checkout of the release revision.

```sh
pnpm install --frozen-lockfile
pnpm db:start
pnpm local:env
pnpm build
node --env-file=.env.local scripts/check-client-bundle.mjs
pnpm start
```

A new database applies the migrations and loads the Fieldwork demo. The environment command generates the local web and worker credentials. The bundle check verifies the private Supabase key is absent from the browser assets. Keep this terminal open. [Open InterviewFlow](http://127.0.0.1:3000)

Next.js listens on loopback. Check `docker ps` for Supabase's published ports. On Docker Desktop these can bind to all interfaces, including Mailpit, which holds sign-in codes. Keep the stack on a trusted network or restrict those ports with the host firewall. [Supabase local development](https://supabase.com/docs/guides/local-development)

For coding interviews, open a second terminal in the same checkout. Pull the three pinned images on first use, then start the judge.

```sh
docker pull gcc:14.2.0@sha256:b99b86a28812b1e6453a231a947dc43d76fe192788a12f344a9b568bf9f5d24c
docker pull python:3.13-slim-bookworm@sha256:a5a7017efc5969e00ae2b91c8eb0631049a569652aa4ffc4501769049ae45c72
docker pull eclipse-temurin:21-jdk-jammy@sha256:b2711c65970c1227197c29c46e669bfdbb137524e9da0e664703a140ec25a040
pnpm judge:start
```

Wait for `C++20, Python 3 and Java coding judge online.` before running or submitting code. [Coding interview walkthrough](coding-judge.md#running-an-interview)

A local Docker Compose judge can also run in the background. Use one judge per database. [Compose setup and local connection settings](coding-judge.md#run-on-a-server)

## Try one cycle

1. Open the [Spring cycle](http://127.0.0.1:3000/teams/fieldwork/spring-2027) in a private browser window. Select **Sign in to apply**, use a new address such as `pilot-applicant@example.test`, and enter the six-digit code from [Mailpit](http://127.0.0.1:54324). Complete and submit the application.
2. In a separate browser profile, sign in as `lead@example.test`. Open **Applications**, select the Spring cycle, assign two reviewers, and complete the [staff walkthrough](../README.md#try-the-recruitment-workflow). The [Fall cycle](http://127.0.0.1:3000/teams/fieldwork/fall-2026) has 200 example applications if you want to inspect a populated queue.
3. In another terminal run `pnpm worker:once`. Each invocation processes up to ten due events. Open the receipt, invitation or decision message in the checkout's `.outbox-capture/` directory. Mailpit holds the sign-in codes.

To run your own team, sign in once as its intended owner and run the following from the checkout with that same verified email address. Open **Cycles & profile**, publish a cycle, and share its recruitment URL.

```sh
pnpm bootstrap organization my-team "My Team" owner@example.test
```

## Stop, restart and upgrade

- **Stop.** Press Ctrl+C in the web and judge terminals. Run `pnpm exec supabase stop` to stop the local database and retain its volumes.
- **Restart the same release.** Start Docker, then run `pnpm db:start` and `pnpm start`. Start `pnpm judge:start` in the other terminal for coding interviews.
- **Upgrade an existing pilot.** Stop the web and judge processes. Back up the database and private résumé files together. Check out the new revision, run `pnpm install --frozen-lockfile`, then `pnpm db:start` and `pnpm exec supabase migration up`. Run `pnpm local:env`, rebuild and scan as above, then restart both processes. Run a sign-in, a private PDF download and a coding submission using a test account.
- **Verify a release.** The integration and browser suites replace local fixtures. Use a disposable Supabase project for those suites. [Verification commands](../README.md#verify-locally)

For a future deployment with public HTTPS, real email and scheduled jobs, use the [hosted deployment and recovery guide](hosted-release.md).
