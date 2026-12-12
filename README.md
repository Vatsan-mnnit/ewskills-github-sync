# EWSkills Sync — GitHub Portfolio Tracker

A Chrome (Manifest V3) extension that syncs your solved [EWskills](https://www.ewskills.com/) embedded systems, firmware, C/C++, and Verilog challenges directly to your GitHub account—structured cleanly for technical interviewers and hiring managers.

## Features

- **Auto-Sync on Pass & One-Click Manual Push**: Detects accepted submissions on `ewskills.com/task/<slug>/<id>` and also provides a floating **Push to GitHub** widget + popup **Commit Solution** button.
- **Full Monaco Editor Extraction**: Reads complete source code directly from EWskills' Monaco Editor (including C, C++, and Verilog) along with language standards (`C11`, `C++17`, etc.) and Verilog testbenches (`testbench.v`).
- **Interviewer-Ready GitHub Repository**:
  - Organizes challenges cleanly by engineering track (e.g. `embedded-c/0087-set-or-clear-a-specific-bit-in-a-register/solution.c`).
  - Saves a formatted problem `README.md` (statement, difficulty, track, test-case verification status, and source link) in each challenge folder.
  - Maintains a root `README.md` **Portfolio Progress Dashboard** with Shields.io badges, difficulty/track totals, and challenges grouped by engineering track and subtopic.
  - Commits all updated files in a single atomic GitHub commit.

## Installation (Load Unpacked in Chrome / Edge / Brave)

1. Open `chrome://extensions/` (or `edge://extensions/`).
2. Enable **Developer mode** (top-right toggle).
3. Click **Load unpacked** and select this folder (`EWskills extension`).
4. Click the **EWSkills Sync** extension icon → **Settings** (gear icon).
5. Generate a GitHub Personal Access Token (`repo` scope), click **Verify Token**, choose or create a **public** repository (e.g. `ewskills-solutions`), and click **Save Settings**.
6. Open any challenge on `https://www.ewskills.com/`, solve it, and watch your GitHub portfolio update automatically (or click **Push to GitHub** anytime).

## Privacy & Disclaimer

- Your GitHub Personal Access Token is stored locally in `chrome.storage.local` and sent only to `https://api.github.com`.
- This is an unofficial community project and is not affiliated with EWskills or ElectronicWings.

## License

MIT — see [LICENSE](./LICENSE).
