# The test site

A private copy of School Scanner for trying a branch (the paywall, a new section, a data change) without touching the real site. Built 2026-12-10 (delivery card "Test environment").

## What it is

| | Real site | Test site |
|---|---|---|
| Address | schoolscanner.co.uk | an address like `dxxxxxxxx.cloudfront.net` (shown after each deploy) |
| Who can open it | anyone | anyone with the password (a login box) |
| Search engines | indexed | never: password, `X-Robots-Tag: noindex`, and `robots.txt` says `Disallow: /` |
| Backend | stack `schoolscanner` | stack `schoolscanner-test`: its own Lambda, answer counters, CloudWatch dashboard and logs |
| Answer limits | 10 per visitor, 500 per day | 30 per visitor, 100 per day (so a test cannot run up a bill) |
| Feedback cards on Trello | yes | none |
| Features | repository variable `FEATURES` | whatever you type when you deploy (e.g. `platform.paywall:on`) |
| Front end | S3 bucket `school-scanner-web` | its own private S3 bucket, served only through CloudFront |
| Banner | none | a red "TEST SITE" bar at the top of every page |

It shares with the real site: the OpenAI key (so test answers count against the same $50 monthly limit), the admin key, the AWS account and the government data sources.

## Deploying a branch

1. GitHub > **Actions** > **Deploy test site** > **Run workflow**.
2. Leave **Use workflow from** on `master` (the AWS login only trusts master).
3. Type the branch name in **ref** (for example `claude/paywall-1234`), and any features in **features** (for example `platform.paywall:on`).
4. When it finishes, the run's summary shows the address. Open it, and sign in with user name `test` and the password you set.

Deploying again replaces what is there. Nothing about the real site changes at any point; a test (`unit/deploy-test-workflow.test.js`) checks the workflow cannot name the real stack, bucket or distribution.

## One-time set-up (owner)

1. **Password.** GitHub > repository **Settings** > **Secrets and variables** > **Actions** > **New repository secret**: name `TEST_SITE_PASSWORD`, at least 12 characters. The deploy refuses to run without it. To change the password, change the secret and deploy again.
2. **AWS permissions.** The deploy role (`GitHubActions-SchoolScanner`, the one in the secret `AWS_DEPLOY_ROLE_ARN`) was built for the real site and cannot create the CloudFront and S3 pieces of the test site. The first test deploy (2026-12-10) stopped with `AccessDenied` on `cloudfront:CreateFunction` and `cloudfront:CreateOriginAccessControl`. Add this as an extra inline policy on that role (IAM > Roles > GitHubActions-SchoolScanner > Add permissions > Create inline policy > JSON; name it `schoolscanner-test-site`):

```json
{
  "Version": "2012-10-17",
  "Statement": [
    {
      "Sid": "TestSiteCloudFront",
      "Effect": "Allow",
      "Action": [
        "cloudfront:CreateFunction", "cloudfront:UpdateFunction", "cloudfront:DeleteFunction", "cloudfront:DescribeFunction", "cloudfront:GetFunction", "cloudfront:PublishFunction", "cloudfront:ListFunctions",
        "cloudfront:CreateOriginAccessControl", "cloudfront:GetOriginAccessControl", "cloudfront:GetOriginAccessControlConfig", "cloudfront:UpdateOriginAccessControl", "cloudfront:DeleteOriginAccessControl", "cloudfront:ListOriginAccessControls",
        "cloudfront:CreateDistribution", "cloudfront:CreateDistributionWithTags", "cloudfront:GetDistribution", "cloudfront:GetDistributionConfig", "cloudfront:UpdateDistribution", "cloudfront:DeleteDistribution", "cloudfront:ListDistributions",
        "cloudfront:TagResource", "cloudfront:UntagResource", "cloudfront:ListTagsForResource",
        "cloudfront:CreateResponseHeadersPolicy", "cloudfront:GetResponseHeadersPolicy", "cloudfront:UpdateResponseHeadersPolicy", "cloudfront:DeleteResponseHeadersPolicy", "cloudfront:ListResponseHeadersPolicies"
      ],
      "Resource": "*"
    },
    {
      "Sid": "TestSiteBucket",
      "Effect": "Allow",
      "Action": [
        "s3:CreateBucket", "s3:DeleteBucket", "s3:ListBucket", "s3:GetBucketLocation",
        "s3:PutBucketPolicy", "s3:GetBucketPolicy", "s3:DeleteBucketPolicy",
        "s3:PutBucketPublicAccessBlock", "s3:GetBucketPublicAccessBlock",
        "s3:PutEncryptionConfiguration", "s3:GetEncryptionConfiguration",
        "s3:PutBucketTagging", "s3:GetBucketTagging",
        "s3:PutObject", "s3:GetObject", "s3:DeleteObject"
      ],
      "Resource": ["arn:aws:s3:::schoolscanner-test-*", "arn:aws:s3:::schoolscanner-test-*/*"]
    }
  ]
}
```

   The CloudFront actions cannot be limited to one resource when they create something, so they apply to the account's CloudFront; the S3 ones are limited to buckets whose names start `schoolscanner-test-`. This list is a best estimate: if a later run stops with another `AccessDenied`, the error names the action, so add it here and to the role. (The role also needs the usual CloudFormation, Lambda, IAM, DynamoDB, API Gateway, CloudWatch and SSM permissions, which it already has for the real stack.)
3. **If a deploy fails part way,** the stack is left in `ROLLBACK_COMPLETE` and cannot be reused: CloudFormation > Stacks > `schoolscanner-test` > Delete, then run the workflow again.
4. **First deploy.** Run the workflow once on `master`. CloudFront takes a few minutes to create the first time.

## Trying the paywall preview

The feature `platform.paywall_preview` tints the sections that will sit behind the paywall and labels each "Behind the paywall"; nothing is hidden or locked. It is off by default, so the real site never shows it. To see it: **Deploy test site**, ref = the branch (or `master`), and put `platform.paywall_preview:on` in **features**. Which sections count as paid is one list on the server (`PAID_TITLES` in `functions/research/section-titles.js`; every model-written section must be paid or deliberately free, a test enforces it), so changing the line between free and paid is a one-line edit.

## What it costs

Pennies a month when idle: S3 storage of a few files, CloudFront and Lambda inside the free allowances, DynamoDB on demand. Answers cost the same as on the real site (about 4 pence each), capped at 100 a day.

## Taking it down

CloudFormation > delete the stack `schoolscanner-test`. Empty its bucket first (it will not delete while it holds files): `aws s3 rm s3://<TestBucketName> --recursive`. The real site is not affected.

## Limits and what comes next

- The address is CloudFront's own. A name such as `test.schoolscanner.co.uk` needs a certificate and a DNS record: a later step.
- The password box is HTTP basic authentication in a CloudFront function. The credential is in the function's code (visible to anyone who can read the AWS account), and it protects against the public, not against account administrators.
- Real payment will use the payment provider's test keys on this site only, when the paywall is built.
- The test site's analytics go to its own dashboard (named after the stack, `schoolscanner-test`), not the real one.

## Trying the free answer and the unlock

Deploy test site with the features `platform.paywall:on,platform.paywall_test_unlock:on`. A search for a school (Branch 1) or a comparison (Branch 2) now returns the free answer in about 10 seconds: the header, the official-record tables and a panel "What unlocks behind the paywall" with an **Unlock the full report** button. The button is free on the test site; it runs the full research (about 35 seconds) and shows the full report under the same header. Without `platform.paywall_test_unlock` the panel says the full report is not on sale yet and offers no button. Never switch `platform.paywall_test_unlock` on for the real site: it gives the full report away.

**Price buttons (the fake door).** Add `platform.paywall_fake_door:on` to the features: the free answer then shows three offers (one report £1, 5 for £4, 40 for £15). Choosing one is only counted (see docs/source-tracking.md); the page says nothing is on sale and nothing was charged. This is the one to switch on for the real site first, when the owner decides to measure interest: it sells nothing and gives nothing away.

