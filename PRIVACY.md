# Privacy Policy — EWSkills Sync

**Last updated:** December 12, 2026

EWSkills Sync ("the Extension") is an open-source browser extension that helps users commit their solved EWskills coding challenges to their own GitHub repository.

## Data Handled by the Extension

- **GitHub Personal Access Token & Settings:** Stored exclusively on your device using `chrome.storage.local`. Tokens are never transmitted to any third-party server, analytics service, or developer server—only directly to `https://api.github.com` to authenticate and commit files to the repository you select.
- **Problem Metadata & Solution Code:** Read from the active `ewskills.com` task page only when you trigger a manual push or when auto-sync detects a passed submission, and committed directly to your chosen GitHub repository.
- **Local Sync History:** A summary of synced problem IDs, titles, and commit links is stored locally in `chrome.storage.local` to render your popup progress stats.

## Data Sharing & Tracking

- The Extension does **not** collect telemetry, analytics, ads, browsing history outside `ewskills.com`, or personal data.
- No data is sold, shared, or transferred to any external party other than GitHub's official REST API (`https://api.github.com`) for commits requested by you.

## Contact & Source Code

Source code is publicly available at [Vatsan-mnnit/ewskills-github-sync](https://github.com/Vatsan-mnnit/ewskills-github-sync). For questions or issues, please open an issue in the repository.
