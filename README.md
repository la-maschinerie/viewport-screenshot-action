# 4-Viewport Screenshot Check

See your page the way your visitors do, on every pull request.
This action takes screenshots of a URL on a phone (390×844), a tablet (768×1024), a desktop (1440×900) and a wide desktop (1728×1117).
For each size it checks whether the page scrolls sideways, the classic sign of a broken mobile layout. If it does, the step fails.

The browser runs on [Apify](https://apify.com/lamaschinerie/vier-formate-screenshot), so your runner needs no Chrome, no Playwright and no fonts.

## Quick start

1. Create an [Apify API token](https://console.apify.com/settings/integrations).
2. Save it in your repository as a secret named `APIFY_TOKEN` (Settings → Secrets and variables → Actions).
3. Add a workflow:

```yaml
name: Viewport check
on: pull_request

jobs:
  screenshots:
    runs-on: ubuntu-latest
    steps:
      - uses: la-maschinerie/viewport-screenshot-action@v1
        with:
          url: https://staging.example.com
          apify-token: ${{ secrets.APIFY_TOKEN }}

      - uses: actions/upload-artifact@v4
        if: always()
        with:
          name: viewport-screenshots
          path: viewport-screenshots
```

The job summary shows a table with all four sizes. The PNG files and `report.json` are in the artifact.

## Inputs

| Input | Default | What it does |
|---|---|---|
| `url` | (required) | Public address to check, for example your preview deployment. |
| `apify-token` | empty | Your Apify API token. Without it the step is skipped with a warning. |
| `full-page` | `false` | `true` captures the whole page from top to bottom, not just the first screen. |
| `wait-seconds` | `1` | Extra wait after loading, 0 to 10 seconds, for pages that load content late. |
| `fail-on-overflow` | `true` | Fail the step when any size scrolls sideways. Set `false` to only report. |
| `output-dir` | `viewport-screenshots` | Folder for the PNG files and `report.json`. |
| `timeout-seconds` | `240` | Maximum time for the check, 30 to 300 seconds. |

## Outputs

| Output | Values |
|---|---|
| `status` | `passed`, `overflow`, `failed` or `skipped` |
| `overflow` | `true` when at least one size scrolls sideways |
| `screenshots-dir` | Full path of the output folder |

## Price

The action itself is free. Each check runs our Apify actor on your Apify account: **0.02 USD per successful check**, billed by Apify.
A check is successful when all four screenshots exist. Failed checks are not charged.

## Good to know

- The page must be publicly reachable. Pages behind a login cannot be captured, and internal addresses (localhost, private networks) are refused.
- The action checks sideways scrolling automatically. It does not judge your design: look at the screenshots yourself.
- Pull requests from forks get no secrets on GitHub. The step is then skipped with a warning and does not fail. We do not recommend `pull_request_target` for this, because it would run code from the fork with your secrets.
- Your token is only sent to `api.apify.com` and is masked in the log.
- Only check pages you are allowed to capture.

## About

Made by [La Maschinerie](https://la-maschinerie.de) (Edgar Roth Solutions). More offers: [github.com/la-maschinerie/katalog](https://github.com/la-maschinerie/katalog).
Security problems: see [SECURITY.md](SECURITY.md). License: MIT.
