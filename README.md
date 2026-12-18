# Underpass connect

Connect a GitHub Actions job to your [Underpass](https://getunderpass.com) network, so it can deploy to and test against your private servers. **No secret is stored in GitHub.**

The job proves which repository, branch and run it is with GitHub's own signed identity token. Your Underpass server checks that against a **trusted workflow** you set up in the dashboard, and gives the job a key that works once and expires in minutes. The job joins as a temporary machine and leaves when it ends.

## Setup

1. In the dashboard, open **Keys → GitHub Actions** and click **Add trusted workflow**. Enter the repository (like `acme/api`), the branches whose workflows may join (like `main`), and the tags they join with (like `tag:ci`).
2. Add the steps it shows you to your workflow:

```yaml
permissions:
  id-token: write # lets the job prove which repository and branch it is
  contents: read

jobs:
  deploy:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: getunderpass/connect@v1
        with:
          trust: wf_abc123 # your trusted workflow's ID; not a secret
      - run: ssh deploy@web-1 ./deploy.sh
```

3. In **Access controls**, allow `tag:ci` to reach what the job needs, and nothing else.

## What can join

- Only the repository you named. It's pinned by GitHub's numeric ID on first use, so a repository deleted and re-created under the same name can't use the rule.
- Only the branches you listed: `main`, a pattern like `release/*`, `*` for any branch, or tags like `refs/tags/v*`.
- Never pull requests, including ones from forks, and never `pull_request_target` workflows.
- Optionally, only jobs in a GitHub environment, so its required reviewers and wait timers apply.

Every join and every refusal is in the audit log, with the repository, branch, commit, run and who started it.

## Inputs

| Input | Default | |
|---|---|---|
| `trust` | (required) | The trusted workflow's ID, from the dashboard |
| `hostname` | `gh-<repository>-<run ID>` | The machine's name in the network |
| `server` | `https://coord.getunderpass.com` | Your coordination server, if you run your own |
| `audience` | `underpass` | The identity token's audience, if your server uses another |
| `download` | `<server>/download/latest` | Where the client is downloaded from |

## Outputs

| Output | |
|---|---|
| `ip` | The job's address in the network |
| `name` | The job's full name in the network |

## Requirements

- Linux or macOS runners (GitHub-hosted or your own, with `sudo`).
- `permissions: id-token: write` on the workflow or job.

Pin the action to a release, or to a commit SHA for the strictest setups.
