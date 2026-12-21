---
name: check-deploy
description: Watch the latest StockBrief GitHub Actions run and summarise company-news throttling and cache behaviour. Use after a push or when asked how a scheduled run went.
---

# Check the deploy

1. Latest run: `gh run list --repo svignesh07/stockbrief --limit 1 --json databaseId,status,event`.
2. Wait with `timeout 580 gh run watch <id> --repo svignesh07/stockbrief --exit-status > /dev/null`, then `gh run view <id> --repo svignesh07/stockbrief` for job status.
3. Do NOT dump the log. Filter it: `gh run view <id> --repo svignesh07/stockbrief --log | grep -E "\[company-news\]|Cache (restored|saved|not found)|\[prices\]|FAILED"`.
4. Report: pass/fail, per engine searches done or why skipped (cool-down until when, "previous run less than 2 h ago", nothing due), any 429, and whether the cache restored.
5. Normal outcomes to recognise: a push inside the 2 h gap makes no company searches; Google paused after a 429 stays paused 6/12/24/48 h; a changed cache path list causes one "Cache not found".
6. To force searches: `gh workflow run deploy.yml --repo svignesh07/stockbrief` (manual runs bypass the gap, never a cool-down).
