# Putting School Scanner on its own domain (schoolscanner.co.uk)

The site is served by one CloudFront distribution (`E2NZ0O827VD30U`, address `d3jaoys6w4aver.cloudfront.net`) from the S3 bucket `school-scanner-web`; the research API is a Lambda Function URL. The distribution is **not** defined in `template.yaml` (only its security-headers policy is, and the deploy attaches that policy), so the domain is set up in the AWS console, by a person with admin access. Nothing here changes what the deploy does to the distribution: the deploy only sets the security-headers policy, from the distribution's current configuration, so the alias and certificate added below are kept.

The only place the code or `template.yaml` names the site's address is the API's allowed-origins list (`FunctionUrlConfig.Cors.AllowOrigins`). Without the new name in it, a page on the new domain loads but its questions are blocked by the browser.

## Costs

| Item | Cost |
|---|---|
| Registering schoolscanner.co.uk (Route 53) | A yearly fee; the console shows the exact price before you pay. |
| Route 53 hosted zone | $0.50 a month (not prorated); DNS query charges are negligible at this size. |
| HTTPS certificate (AWS Certificate Manager) | Free for public certificates used with CloudFront. Choose the ordinary one, not "exportable" ($15). |
| Alternate domain name on CloudFront | No extra charge with "SNI only" (do not choose dedicated IP: that costs extra). |

## Steps (in the AWS console)

1. **Register the domain.** Route 53 > Registered domains > Register domains > search `schoolscanner.co.uk` > add to cart > Continue. Enter the registrant's contact details (who owns the domain), leave auto-renew on, complete the order. Check what the console says about hiding contact details for .co.uk: AWS's documentation says privacy protection for .co.uk needs a support case. Registration can take minutes to hours: watch Route 53 > Registered domains > Pending requests.
2. **Hosted zone.** Registering in Route 53 creates one automatically. Check Route 53 > Hosted zones lists `schoolscanner.co.uk`.
3. **Certificate (region must be US East, N. Virginia, `us-east-1`).** Certificate Manager > Request > Request a public certificate. Domain names: `schoolscanner.co.uk` and `www.schoolscanner.co.uk`. Validation: DNS. Key algorithm: RSA 2048. Request, open the certificate and press **Create records in Route 53**. Wait until its status is **Issued** (usually minutes).
4. **CloudFront.** CloudFront > Distributions > `E2NZ0O827VD30U` > General > Settings > Edit. Alternate domain names: add `schoolscanner.co.uk` and `www.schoolscanner.co.uk`. Custom SSL certificate: choose the certificate from step 3. Leave "legacy clients support" off (SNI only). Save, and wait for the distribution to say **Deployed**.
5. **DNS records.** Route 53 > Hosted zones > `schoolscanner.co.uk` > Create record. Leave the name empty (the bare domain), type **A**, **Alias** on, route traffic to **Alias to CloudFront distribution**, choose the distribution, Create. Repeat for type **AAAA** (IPv6). Then the same pair of records with the name `www`.
6. **Allowed origins.** Merge the pull request that adds `https://schoolscanner.co.uk` and `https://www.schoolscanner.co.uk` to `AllowOrigins` in `template.yaml` (it is deliberately left unmerged until step 5 works) and wait for the deploy.
7. **Check.** Open `https://schoolscanner.co.uk` (DNS can take a few minutes to an hour): the padlock shows, the page loads, a question gets an answer. If the page loads but answers fail, the browser console shows a CORS error: step 6 has not deployed yet.

## Afterwards

- The old `d3jaoys6w4aver.cloudfront.net` address keeps working and stays in the allowed origins; nothing is removed.
- Decisions still open: whether `www` should redirect to the bare domain; email on the domain (feedback replies); the privacy notice (parked) names the controller and contact address, so it needs the domain.

## Undo

Remove the alternate domain names from the distribution (step 4) and the two DNS record pairs (step 5): the site is back to the CloudFront address only. A registered domain is not refunded; turn off auto-renew if it is not wanted.
