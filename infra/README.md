# AWS static hosting

Each site is a private S3 bucket behind CloudFront. DNS stays at Namecheap, because its email forwarding needs Namecheap DNS.

| File              | What it is                                                        |
| ----------------- | ----------------------------------------------------------------- |
| `account.yml`     | Once per account: cost alert, GitHub Actions login                |
| `static-site.yml` | Once per site: bucket, certificate, CloudFront, deploy role       |
| `sync-site.sh`    | Upload a built site. Used by CI and `make deploy`                 |
| `smoke-test.js`   | Check a live site, optionally against a local build with `--dist` |

Needs the AWS CLI and `rclone`. Run everything in `us-east-1`.

## Create

```sh
aws cloudformation deploy --stack-name account --template-file infra/account.yml \
  --parameter-overrides AlertEmail=you@example.com

aws cloudformation deploy --stack-name site-jmchilton-net --template-file infra/static-site.yml \
  --capabilities CAPABILITY_IAM --parameter-overrides \
  DomainName=jmchilton.net AlternateName=www.jmchilton.net GitHubRepo=jmchilton/jmchiltondotnet

aws cloudformation deploy --stack-name site-galaxy-brain --template-file infra/static-site.yml \
  --capabilities CAPABILITY_IAM --parameter-overrides DomainName=galaxy-brain.jmchilton.net
```

Site stacks pause until the certificate's validation CNAMEs (shown in the ACM console) are added at Namecheap. Leave those records in place; renewal uses them.

## Switch DNS

1. Upload, then run the smoke test against the stack's `CloudFrontDomain`.
2. At Namecheap: ALIAS for `@`, CNAME for `www` and `galaxy-brain`, each to its `CloudFrontDomain`. Leave the MX and TXT records alone.
3. Run the smoke test against the real hostnames.

Rollback: point the records back at the old server.

## Test

```sh
node --test infra/url-rewrite.test.js
uvx cfn-lint infra/*.yml
```
