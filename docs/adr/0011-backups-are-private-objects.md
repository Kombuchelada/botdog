# Backups are private objects in a public-by-default bucket

Database snapshots upload with a private ACL through `uploadPrivateObject`, and
the admin page streams them through the app. Everything else in the bucket stays
public-read.

## Context

The Spaces bucket serves attachments and avatars straight to browsers, so
`uploadObject` uploads public-read with a year-long immutable cache header.
Until 2026-09 every backup went up through it too, so the whole database (game
saves, archived messages) sat at `…/backups/latest.db.gz` for anyone who
guessed the key, and the CDN held a copy. Bucket *listing* was always denied;
guessable keys were the hole
([#26](https://github.com/Kombuchelada/botdog/pull/26), `5e2abf0`).

Backups are the only copy of the data
([0004](0004-backups-live-in-object-storage.md)), so they can't move somewhere
less durable to become private.

## Decision

- Snapshots upload through `uploadPrivateObject`: `ACL: private` and
  `Cache-Control: private, no-store`. `getObject` reads one back with the
  bucket's credentials.
- `/admin/backup` lists recent snapshots and streams downloads through the app
  behind admin auth. The DO console works too.
- The download route takes the key from the query string, so `isBackupKey`
  restricts it to backup keys; otherwise it would read any object in the bucket
  (`test/backup-download.test.js`).
- A confirm-gated **Make all backups private** button on `/admin/backup` flipped
  the existing objects in place. It is idempotent.

## Alternatives rejected

- **Make the whole bucket private.** Attachments and avatars are meant to be
  public and are served from the CDN; they'd all need signed URLs or a proxy.
- **A second, private bucket for backups.** Another set of credentials and env
  vars for one key prefix, when a per-object ACL does the job.
- **Unguessable backup keys.** Still public, still on the CDN, and one leaked
  link away from the whole database.

## Consequences

- Never route a backup (or anything else private) through `uploadObject`. The
  bucket's default is public.
- Flipping an object's ACL doesn't reach the CDN. After the one-off repair,
  `backups/*` has to be purged from the CDN cache in the DigitalOcean dashboard.
- Downloading a backup now needs admin auth or DO console access.
